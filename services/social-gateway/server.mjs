import express from "express";
import http from "node:http";
import https from "node:https";
import { pipeline } from "node:stream";
import { equal, twitterSignature } from "./twitter.mjs";
import { verifyTikTok } from "./tiktok.mjs";

const app = express();
app.disable("x-powered-by");
app.enable("case sensitive routing");
app.enable("strict routing");

const backend = new URL(process.env.BACKEND_URL);
const voice = new URL(process.env.VOICE_INGRESS_URL);
const meta = new URL(process.env.META_INGRESS_URL);
const key = process.env.OMNI_INGRESS_KEY;
if (!key) throw new Error("OMNI_INGRESS_KEY required");

const hopHeaders = [
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "te", "trailer", "transfer-encoding", "upgrade",
];

function proxyHeaders(source) {
  const headers = { ...source };
  for (const name of [...hopHeaders, ...(source.connection ?? "").split(",")]) {
    delete headers[name.trim().toLowerCase()];
  }
  return headers;
}

function forward(req, res, target, verified = false) {
  const headers = proxyHeaders(req.headers);
  delete headers["x-omni-ingress"];
  delete headers["x-matched-path"];
  if (verified) headers["x-omni-ingress"] = key;
  if (Buffer.isBuffer(req.body)) headers["content-length"] = req.body.length;
  const client = target.protocol === "https:" ? https : http;
  const upstream = client.request(target, {
    method: req.method,
    path: req.originalUrl,
    headers,
    timeout: 30_000,
  }, (response) => {
    res.writeHead(response.statusCode, proxyHeaders(response.headers));
    pipeline(response, res, () => {});
  });
  upstream.on("timeout", () => upstream.destroy());
  upstream.on("error", () => {
    if (res.headersSent) res.destroy();
    else res.sendStatus(502);
  });
  res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });
  if (Buffer.isBuffer(req.body)) upstream.end(req.body);
  else pipeline(req, upstream, () => {});
}

const voiceRoutes = [
  "/webhook/vapi-tools", "/api/vapi-tools", "/webhook/vapi-end-of-call", "/vapi-end-of-call",
];
const metaRoutes = [
  "/webhook/whatsapp", "/webhook/sms", "/webhook/messenger", "/webhook/instagram",
  "/webhook/threads", "/webhook/telnyx", "/webhook/twilio-voice",
];
const socialRoutes = (provider) => [
  `/webhook/${provider}`, `/api/webhook/${provider}`, `/api/messaging/${provider}/webhook`,
];
const raw = express.raw({ type: () => true, limit: "1mb", inflate: false });

app.get("/healthz", (_req, res) => res.sendStatus(204));
app.all(voiceRoutes, (req, res) => forward(req, res, voice));
app.all(metaRoutes, (req, res) => forward(req, res, meta));
app.get(socialRoutes("twitter"), (req, res) => {
  const secret = process.env.TWITTER_OAUTH2_CLIENT_SECRET || process.env.TWITTER_API_SECRET;
  const token = req.query.crc_token;
  if (!secret) return res.sendStatus(503);
  if (typeof token !== "string" || !token || token.length > 1024) return res.sendStatus(400);
  return res.json({ response_token: twitterSignature(secret, token) });
});
app.post(socialRoutes("twitter"), raw, (req, res) => {
  const modernSecret = process.env.TWITTER_OAUTH2_CLIENT_SECRET;
  const secret = modernSecret || process.env.TWITTER_API_SECRET;
  const header = modernSecret ? "x-twitter-webhooks-signature-oauth2" : "x-twitter-webhooks-signature";
  if (!secret || !Buffer.isBuffer(req.body) ||
      !equal(twitterSignature(secret, req.body), req.get(header))) {
    return res.sendStatus(401);
  }
  return forward(req, res, backend, true);
});
app.get(socialRoutes("tiktok"), (req, res) => {
  const token = process.env.TIKTOK_VERIFY_TOKEN;
  if (!token || typeof req.query.verify_token !== "string" || !equal(token, req.query.verify_token)) {
    return res.sendStatus(403);
  }
  if (typeof req.query.challenge !== "string" || !req.query.challenge) return res.sendStatus(400);
  return res.type("text/plain").send(req.query.challenge);
});
app.post(socialRoutes("tiktok"), raw, (req, res) => {
  if (!Buffer.isBuffer(req.body) ||
      !verifyTikTok(process.env.TIKTOK_CLIENT_SECRET, req.get("tiktok-signature"), req.body)) {
    return res.sendStatus(401);
  }
  return forward(req, res, backend, true);
});
app.use((_req, res) => res.sendStatus(404));
app.use((err, _req, res, _next) => res.sendStatus(err.status ?? 500));

const server = app.listen(Number(process.env.PORT || 8080));
server.headersTimeout = 5_000;
server.requestTimeout = 20_000;
