import { cookies } from "next/headers";
import { demoMode, sessionSecret } from "../config";
import { accountGrant } from "../permissions";
import { resolveRole } from "./access";
import { ensureMember, loadCrm } from "./db";
import type { Role } from "./types";

const COOKIE = "fdc_crm_session";
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type CrmSession = {
  email: string;
  name: string;
  role: Role;
  demo: boolean;
  exp: number;
};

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

export async function createCrmToken(input: { email: string; name: string; demo?: boolean }): Promise<{ token: string; exp: number }> {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const body: Token = {
    kind: "crm",
    email: input.email.toLowerCase(),
    name: input.name.slice(0, 80),
    demo: Boolean(input.demo),
    exp: Date.now() + TTL_MS,
  };
  const encoded = bytesToB64url(new TextEncoder().encode(JSON.stringify(body)));
  const sig = await hmac(secret, encoded);
  return { token: `${encoded}.${sig}`, exp: body.exp };
}

export async function readCrmToken(token: string | undefined | null): Promise<Token | null> {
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
    if (json.exp < Date.now()) return null;
    if (json.demo && !demoMode()) return null;
    return json;
  } catch {
    return null;
  }
}

export function crmCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.VERCEL === "1",
    maxAge,
  };
}

export async function readCrmSession(): Promise<CrmSession | null> {
  const jar = await cookies();
  const token = await readCrmToken(jar.get(COOKIE)?.value);
  if (!token) return null;
  // Warehouse accounts are not added to the CRM team. CRM accounts keep their saved role.
  if (accountGrant(token.email) && !accountGrant(token.email)?.sections.includes("crm")) {
    return {
      email: token.email,
      name: token.name,
      role: "WAREHOUSE",
      demo: token.demo,
      exp: token.exp,
    };
  }
  const db = await ensureMember(await loadCrm(), { email: token.email, name: token.name });
  return {
    email: token.email,
    name: token.name,
    role: resolveRole(token.email, db.team),
    demo: token.demo,
    exp: token.exp,
  };
}

export { COOKIE as CRM_COOKIE };
