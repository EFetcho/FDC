import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { sessionSecret } from "./config";
import { UserFacingError } from "./errors";

function key(): Buffer {
  const secret = sessionSecret();
  if (!secret) {
    throw new UserFacingError("The sign-in secret is missing. Add SESSION_SECRET in Vercel.", 500);
  }
  return createHash("sha256").update(secret).digest();
}

export function encryptString(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptString(payload: string): string {
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) {
    throw new UserFacingError("Stored data could not be read. Sign in again.", 500);
  }
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const plain = Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]);
  return plain.toString("utf8");
}

