import { createHmac } from "node:crypto";
import { equal } from "./twitter.mjs";

export function verifyTikTok(secret, header, body, now = Date.now() / 1000) {
  const parts = header?.match(/^t=(\d{1,12}),s=([0-9a-f]{64})$/);
  if (!secret || !parts || Math.abs(now - Number(parts[1])) > 300) return false;
  const signature = createHmac("sha256", secret).update(parts[1] + ".").update(body).digest("hex");
  return equal(signature, parts[2]);
}
