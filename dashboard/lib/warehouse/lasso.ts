import { UserFacingError } from "../errors";
import { hasPermission, WAREHOUSE_LASSO_WRITE, type PermissionSubject } from "../permissions";

const DEFAULT_BASE = "https://fdcav.api.lasso.io/api/nx/v1";

export type LassoPage = {
  status: number;
  body: unknown;
  retryAfter?: string | null;
};

export function lassoBase(): string {
  return (process.env.LASSO_API_BASE?.trim() || DEFAULT_BASE).replace(/\/$/, "");
}

export function lassoConfigured(): boolean {
  return Boolean(process.env.LASSO_API_KEY?.trim());
}

/** Off unless explicitly enabled. Development and tests must not write to Lasso. */
export function lassoWritesEnabled(): boolean {
  const value = process.env.LASSO_WRITES_ENABLED?.trim().toLowerCase();
  return value === "true" || value === "1" || value === "yes";
}

/**
 * A live RFID write or serialized asset add needs the global flag and warehouse.lasso.write.
 * That permission is owners plus nix@firstduecom.com and ochoa@firstduecom.com, not the warehouse role.
 */
export function lassoWritesEnabledFor(actor: { email: string; role?: PermissionSubject["role"] } | null | undefined): boolean {
  if (!lassoWritesEnabled() || !actor?.email.trim()) return false;
  return hasPermission({ email: actor.email, role: actor.role ?? null }, WAREHOUSE_LASSO_WRITE);
}

export function stencilField(): string {
  return process.env.LASSO_STENCIL_FIELD?.trim() || "stencil";
}

/** Lasso nx/v1 stores this and returns it. `stencil` is silently dropped. */
export function manufacturerSerialField(): string {
  return "manufacturer_serial_number";
}

export function serialField(): string {
  return process.env.LASSO_SERIAL_FIELD?.trim() || "asset_serial_code";
}

/**
 * nx/v1 accepts the raw key in LASSO-APIKEY. Authorization: Bearer is rejected with 401.
 * A leading "Bearer " or "Token " on the env value is stripped so a copied header still works.
 */
export function lassoAuthorization(): string {
  const key = (process.env.LASSO_API_KEY?.trim() ?? "").replace(/^(bearer|token)\s+/i, "").trim();
  if (!key) throw new UserFacingError("LASSO_API_KEY is not set. Add it in Vercel, then redeploy.", 500);
  return key;
}

export function rowsFromBody(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object") return [];
  const record = body as Record<string, unknown>;
  if (Array.isArray(record.results)) return record.results;
  if (Array.isArray(record.data)) return record.data;
  if (Array.isArray(record.items)) return record.items;
  return [];
}

/** Follow a next link only when it stays on the Lasso API origin and path. */
export function safeLassoUrl(next: string, base = lassoBase()): string | null {
  try {
    const allowed = new URL(base.endsWith("/") ? base : `${base}/`);
    const url = new URL(next, allowed);
    if (url.origin !== allowed.origin) return null;
    if (!url.pathname.startsWith(allowed.pathname.replace(/\/$/, ""))) return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function nextListRequest(body: unknown, fetched: number, page: number): { url?: string; page?: number } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  if (typeof record.next === "string" && record.next.trim()) return { url: record.next.trim() };
  const count = typeof record.count === "number" ? record.count : null;
  const rows = rowsFromBody(body).length;
  if (count !== null && fetched < count && rows > 0) return { page: page + 1 };
  return null;
}

function backoffMs(attempt: number, retryAfter?: string | null): number {
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 8000);
  return Math.min(500 * 2 ** attempt, 8000);
}

export async function lassoRequest(
  url: string,
  init: { method: "GET" | "PATCH" | "POST"; body?: Record<string, string | number | boolean | null> },
  deps?: { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> },
): Promise<LassoPage> {
  if (init.method !== "GET" && !lassoWritesEnabled()) {
    throw new UserFacingError("Lasso writes are turned off. Set LASSO_WRITES_ENABLED only after a test write is approved.", 409);
  }
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const sleep = deps?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const headers: Record<string, string> = {
    Accept: "application/json",
    "LASSO-APIKEY": lassoAuthorization(),
  };
  if (init.body) headers["Content-Type"] = "application/json";

  let lastRetry: string | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetchImpl(url, {
      method: init.method,
      headers,
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    if (response.status === 429 && attempt < 3) {
      lastRetry = response.headers.get("retry-after");
      await sleep(backoffMs(attempt, lastRetry));
      continue;
    }
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = { raw: text.slice(0, 300) };
      }
    }
    return { status: response.status, body, retryAfter: response.headers.get("retry-after") };
  }
  return { status: 429, body: null, retryAfter: lastRetry };
}

export async function lassoList(
  path: string,
  query: Record<string, string> = {},
  deps?: { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; pageLimit?: number; complete?: boolean },
): Promise<unknown[]> {
  const base = lassoBase();
  const first = new URL(`${base}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(query)) first.searchParams.set(key, value);
  if (!first.searchParams.has("page_size")) first.searchParams.set("page_size", "100");

  const rows: unknown[] = [];
  let url = first.toString();
  const limit = deps?.pageLimit ?? 30;
  for (let page = 1; page <= limit; page++) {
    const result = await lassoRequest(url, { method: "GET" }, deps);
    if (result.status === 429) {
      throw new UserFacingError("Lasso is limiting requests. Wait a minute, then refresh.", 429);
    }
    if (result.status === 401 || result.status === 403) {
      throw new UserFacingError("Lasso refused the API key. Check LASSO_API_KEY in Vercel.", 502);
    }
    if (result.status < 200 || result.status >= 300) {
      throw new UserFacingError("Lasso didn't return that list. Try refresh in a minute.", 502);
    }
    const batch = rowsFromBody(result.body);
    if (batch.length === 0 && result.body && typeof result.body === "object" && !Array.isArray(result.body)) {
      const record = result.body as Record<string, unknown>;
      const looksLikeList = "results" in record || "data" in record || "items" in record || "count" in record || "next" in record;
      if (!looksLikeList && ("id" in record || "asset_serial_code" in record || "status_id" in record)) {
        rows.push(record);
      }
      break;
    }
    rows.push(...batch);
    const next = nextListRequest(result.body, rows.length, page);
    if (!next) break;
    if (page >= limit) {
      if (deps?.complete) throw new UserFacingError("Lasso's list was too long to finish.", 503);
      break;
    }
    if (next.url) {
      const safe = safeLassoUrl(next.url, base);
      if (!safe) {
        if (deps?.complete) throw new UserFacingError("Lasso's list was too long to finish.", 503);
        break;
      }
      url = safe;
      continue;
    }
    const paged = new URL(first);
    paged.searchParams.set("page", String(next.page));
    url = paged.toString();
  }
  return rows;
}

export function patchBody(manufacturerSerial: string, serial: string): Record<string, string> {
  if (!serial.trim()) throw new UserFacingError("Refusing to clear the asset serial.", 400);
  const mfr = manufacturerSerial.trim();
  if (!mfr) throw new UserFacingError("Refusing to clear the manufacturer serial.", 400);
  return {
    [manufacturerSerialField()]: mfr,
    [serialField()]: serial,
  };
}

export function patchDescription(id: string, manufacturerSerial: string, serial: string): {
  method: "PATCH";
  url: string;
  body: Record<string, string>;
} {
  return {
    method: "PATCH",
    url: `${lassoBase()}/serialized_items/${encodeURIComponent(id)}`,
    body: patchBody(manufacturerSerial, serial),
  };
}
