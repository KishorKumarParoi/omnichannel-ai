import { createHmac, timingSafeEqual } from "node:crypto";

export function equal(expected, supplied) {
  const actual = Buffer.from(supplied ?? "");
  const reference = Buffer.from(expected);
  return actual.length === reference.length && timingSafeEqual(actual, reference);
}

export function twitterSignature(secret, body) {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("base64");
}
