import crypto from "crypto";

/**
 * Verifies Meta's X-Hub-Signature-256 header for WhatsApp / Facebook
 * webhooks. Meta signs the raw request body with your App Secret.
 *
 * If META_APP_SECRET is not configured, verification is skipped (returns
 * true) so the keyless demo still works. Set it in production to reject
 * forged requests.
 */
export function verifyMetaSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return true; // verification disabled

  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;

  const expected =
    "sha256=" + crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
