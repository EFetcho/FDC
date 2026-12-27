/**
 * Shared warehouse MacBook kiosk. Fail closed unless both env vars are set.
 * The cookie HMAC key is WAREHOUSE_KIOSK_TOKEN, so rotating that secret
 * invalidates every previously issued kiosk session.
 */

export const KIOSK_COOKIE = "fdc_warehouse_kiosk";
export const KIOSK_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export const KIOSK_EMAIL = "warehouse-kiosk@local";
export const KIOSK_NAME = "Warehouse Kiosk";
export const KIOSK_ACTIVATION_PATH = "/api/warehouse/kiosk";
export const KIOSK_LOGOUT_PATH = "/api/warehouse/kiosk/logout";

export type KioskSession = {
  v: 1;
  kind: "warehouse-kiosk";
  iat: number;
  exp: number;
};

export type KioskDecision =
  | { type: "next" }
  | { type: "redirect"; path: string }
  | { type: "json"; status: 403; error: string };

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

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

function safeEqualBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function safeEqualB64(a: string, b: string): boolean {
  try {
    return safeEqualBytes(b64urlToBytes(a), b64urlToBytes(b));
  } catch {
    return false;
  }
}

/** Compare secrets without leaking length through an early return on the raw strings. */
export async function timingSafeEqualText(left: string, right: string): Promise<boolean> {
  const a = await sha256(left);
  const b = await sha256(right);
  return safeEqualBytes(a, b) && left.length > 0 && right.length > 0;
}

export function kioskToken(): string | null {
  const token = process.env.WAREHOUSE_KIOSK_TOKEN?.trim() ?? "";
  return token ? token : null;
}

/** Strip brackets, zone ids, IPv4 ports, and IPv4-mapped IPv6 so allowlist matching is exact. */
export function normalizeIp(value: string | null | undefined): string | null {
  if (!value) return null;
  let ip = value.trim().toLowerCase();
  if (!ip) return null;
  if (ip.startsWith("[") && ip.includes("]")) {
    ip = ip.slice(1, ip.indexOf("]"));
  }
  const zone = ip.indexOf("%");
  if (zone >= 0) ip = ip.slice(0, zone);
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(mapped)) ip = mapped;
  }
  if (/^(?:\d{1,3}\.){3}\d{1,3}:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(":"));
  return ip || null;
}

export function kioskAllowedIps(): string[] {
  const raw = process.env.WAREHOUSE_KIOSK_ALLOWED_IPS?.trim() ?? "";
  if (!raw) return [];
  const ips = raw
    .split(",")
    .map((item) => normalizeIp(item))
    .filter((item): item is string => Boolean(item));
  return [...new Set(ips)];
}

/** Both secrets must be present. Missing either one disables kiosk login and sessions. */
export function kioskEnabled(): boolean {
  return Boolean(kioskToken() && kioskAllowedIps().length > 0);
}

export function ipAllowed(ip: string | null): boolean {
  if (!kioskEnabled() || !ip) return false;
  return kioskAllowedIps().includes(ip);
}

/**
 * Client IP on Vercel. Prefer the platform address, then x-vercel-forwarded-for
 * (Vercel keeps this even if a proxy rewrites x-forwarded-for), then x-real-ip,
 * then the first x-forwarded-for hop. Extra forwarded hops are ignored.
 */
export function clientIp(input: { ip?: string | null; headers: Headers }): string | null {
  const platform = normalizeIp(input.ip);
  if (platform) return platform;
  const vercel = normalizeIp(input.headers.get("x-vercel-forwarded-for")?.split(",")[0]);
  if (vercel) return vercel;
  const real = normalizeIp(input.headers.get("x-real-ip"));
  if (real) return real;
  const forwarded = input.headers.get("x-forwarded-for");
  if (!forwarded) return null;
  return normalizeIp(forwarded.split(",")[0]);
}

export function clientIpFromHeaders(headers: Headers): string | null {
  return clientIp({ headers });
}

export function kioskCookieSecure(): boolean {
  return process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
}

export function kioskCookieOptions(expiresAtMs: number, now = Date.now()) {
  const maxAge = Math.max(60, Math.floor((expiresAtMs - now) / 1000));
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    path: "/",
    secure: kioskCookieSecure(),
    maxAge,
    expires: new Date(now + maxAge * 1000),
  };
}

export function clearKioskCookieOptions() {
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    path: "/",
    secure: kioskCookieSecure(),
    maxAge: 0,
  };
}

export async function createKioskCookie(now = Date.now()): Promise<{ value: string; exp: number }> {
  const secret = kioskToken();
  if (!secret || !kioskEnabled()) throw new Error("Warehouse kiosk login is disabled.");
  const session: KioskSession = { v: 1, kind: "warehouse-kiosk", iat: now, exp: now + KIOSK_SESSION_MS };
  const body = bytesToB64url(new TextEncoder().encode(JSON.stringify(session)));
  const sig = await hmac(secret, body);
  return { value: `${body}.${sig}`, exp: session.exp };
}

export async function readKioskCookie(
  token: string | undefined | null,
  now = Date.now(),
): Promise<KioskSession | null> {
  if (!token || !kioskEnabled()) return null;
  const secret = kioskToken();
  if (!secret) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  let expected = "";
  try {
    expected = await hmac(secret, body);
  } catch {
    return null;
  }
  if (!safeEqualB64(sig, expected)) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))) as KioskSession;
    if (json?.v !== 1 || json.kind !== "warehouse-kiosk") return null;
    if (typeof json.iat !== "number" || typeof json.exp !== "number") return null;
    if (json.exp <= now) return null;
    if (json.exp - json.iat !== KIOSK_SESSION_MS) return null;
    return json;
  } catch {
    return null;
  }
}

export async function kioskActivationAllowed(token: string | null | undefined, ip: string | null): Promise<boolean> {
  if (!kioskEnabled()) return false;
  const secret = kioskToken();
  if (!secret) return false;
  if (!ipAllowed(ip)) return false;
  return timingSafeEqualText(token?.trim() ?? "", secret);
}

export function isWarehouseKioskSurface(pathname: string): boolean {
  return (
    pathname === "/warehouse" ||
    pathname.startsWith("/warehouse/") ||
    pathname === "/api/warehouse" ||
    pathname.startsWith("/api/warehouse/")
  );
}

function isApi(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function isSignInPath(pathname: string): boolean {
  return pathname === "/login" || pathname === "/warehouse/login";
}

/**
 * Gate for a browser that already holds a verified kiosk cookie.
 * IP is checked on every request. Non-warehouse pages go back to /warehouse.
 */
export function kioskMiddlewareDecision(pathname: string, ipOk: boolean): KioskDecision {
  const api = isApi(pathname);
  if (!ipOk) {
    if (api) return { type: "json", status: 403, error: "Warehouse kiosk is locked to the shop network." };
    if (isSignInPath(pathname)) return { type: "next" };
    return { type: "redirect", path: "/warehouse/login" };
  }
  if (pathname === "/warehouse/login") return { type: "redirect", path: "/warehouse" };
  if (isWarehouseKioskSurface(pathname)) return { type: "next" };
  if (api) return { type: "json", status: 403, error: "This kiosk can only open the warehouse." };
  return { type: "redirect", path: "/warehouse" };
}

export function kioskViewer() {
  return {
    email: KIOSK_EMAIL,
    name: KIOSK_NAME,
    role: "WAREHOUSE" as const,
    demo: false,
    source: "kiosk" as const,
  };
}
