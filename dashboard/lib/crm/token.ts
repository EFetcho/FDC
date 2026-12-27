import { demoMode, sessionSecret } from "../config";
import { FULL_SESSION_MS, extendedFullExpiry, sessionCookieOptions } from "../session";

/** Sales CRM cookie. Separate from fdc_session so CRM sign-in is not the operations allow list. */
export const CRM_COOKIE = "fdc_crm_session";

type Token = {
  kind: "crm";
  email: string;
  name: string;
  demo: boolean;
  exp: number;
};

function bytesToB64url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return bytesToB64url(new Uint8Array(sig));
}

function safeEqual(a: string, b: string): boolean {
  try {
    const left = b64urlToBytes(a);
    const right = b64urlToBytes(b);
    if (left.length !== right.length) return false;
    let diff = 0;
    for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
    return diff === 0;
  } catch {
    return false;
  }
}

async function signToken(body: Token): Promise<string> {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const encoded = bytesToB64url(new TextEncoder().encode(JSON.stringify(body)));
  const sig = await hmac(secret, encoded);
  return `${encoded}.${sig}`;
}

/** CRM sign-in lasts 30 days, the same window as a full operations session. */
export async function createCrmToken(
  input: { email: string; name: string; demo?: boolean },
  now = Date.now(),
): Promise<{ token: string; exp: number }> {
  const exp = now + FULL_SESSION_MS;
  const token = await signToken({
    kind: "crm",
    email: input.email.toLowerCase(),
    name: input.name.slice(0, 80),
    demo: Boolean(input.demo),
    exp,
  });
  return { token, exp };
}

export async function readCrmToken(token: string | undefined | null, now = Date.now()): Promise<Token | null> {
  if (!token) return null;
  const secret = sessionSecret();
  if (!secret) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = await hmac(secret, body);
  if (!safeEqual(sig, expected)) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))) as Token;
    if (json.kind !== "crm" || !json.email || typeof json.exp !== "number") return null;
    if (json.exp < now) return null;
    if (json.demo && !demoMode()) return null;
    return json;
  } catch {
    return null;
  }
}

/**
 * Re-sign a CRM cookie once it is at least a day old, using the operations
 * session rule. Returns null when the cookie should stay as it is.
 */
export async function rollCrmSession(
  token: string | undefined | null,
  now = Date.now(),
): Promise<{ token: string; exp: number } | null> {
  const current = await readCrmToken(token, now);
  if (!current) return null;
  const exp = extendedFullExpiry({ stage: "full", exp: current.exp }, now);
  if (exp === null) return null;
  try {
    return {
      token: await signToken({
        kind: "crm",
        email: current.email,
        name: current.name ?? "",
        demo: Boolean(current.demo),
        exp,
      }),
      exp,
    };
  } catch {
    return null;
  }
}

/** Short-lived CRM cookies (OAuth state, clearing). The sign-in cookie uses sessionCookieOptions. */
export function crmCookieOptions(maxAge: number) {
  const seconds = Math.max(0, Math.floor(maxAge));
  const now = Date.now();
  const shared = sessionCookieOptions(now + Math.max(seconds, 60) * 1000, now);
  return {
    httpOnly: shared.httpOnly,
    sameSite: shared.sameSite,
    path: shared.path,
    secure: shared.secure,
    maxAge: seconds,
    expires: new Date(now + seconds * 1000),
  };
}
