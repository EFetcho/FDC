import { randomUUID, timingSafeEqual } from "crypto";
import { json } from "../guard";
import { store } from "../store";
import { UserFacingError } from "../errors";
import { loadJob } from "./jobs";
import { buildPullView, type PullSheet, type PullView, type SheetActor, type SheetLine } from "./pull-sheet";
import { readSheet, saveSheet } from "./pull-store";
import { sheetLinesForGroups } from "./scan-catalog";
import { scanOneCode, type SheetScanDeps } from "./sheet-scan";

/** How long an untouched archway session stays on. Refreshed when tags are still coming through. */
export const ARCHWAY_TTL_SECONDS = 30 * 60;

export const ARCHWAY_SESSION_KEY = "warehouse:archway:session";
export const ARCHWAY_LOCK_KEY = "warehouse:archway:lock";

const USER_ENV = "ARCHWAY_WEBHOOK_USER";
const PASS_ENV = "ARCHWAY_WEBHOOK_PASS";

export type ArchwayKind = "pull" | "return";

export type ArchwaySession = {
  id: string;
  orderId: string;
  kind: ArchwayKind;
  startedAt: string;
  startedByEmail: string;
  startedByName: string;
  lastReadAt: string | null;
  readCount: number;
};

export type ArchwayActor = { email: string; name: string };

export type ArchwayPublic = {
  listening: boolean;
  readCount: number;
  lastReadAt: string | null;
  startedAt: string | null;
  startedBy: string | null;
  other: { orderId: string; kind: ArchwayKind } | null;
};

export type ArchwayIngestBody = {
  ok: boolean;
  applied: number;
  duplicates: number;
  ignored?: "empty" | "no-session" | "no-sheet" | "sheet-not-active" | "busy";
  error?: string;
};

export type ArchwayDeps = SheetScanDeps & {
  now?: () => Date;
  linesFor?: (orderId: string) => Promise<SheetLine[] | null>;
};

type AuthDecision = { ok: true } | { ok: false; status: 401 | 503; error: string };

export function archwayCredentials(): { user: string; pass: string } | null {
  const user = process.env[USER_ENV]?.trim() ?? "";
  const pass = process.env[PASS_ENV]?.trim() ?? "";
  if (!user || !pass) return null;
  return { user, pass };
}

/** Compare two strings without leaking the match through timing. Length mismatches still call timingSafeEqual. */
function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    timingSafeEqual(a, Buffer.alloc(a.length));
    return false;
  }
  return timingSafeEqual(a, b);
}

function parseBasic(header: string | null): { user: string; pass: string } | null {
  if (!header) return null;
  const match = /^Basic\s+([A-Za-z0-9+/=_-]+)$/i.exec(header.trim());
  if (!match) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  if (colon < 0) return null;
  return { user: decoded.slice(0, colon), pass: decoded.slice(colon + 1) };
}

/**
 * Fail closed when the reader password is not configured.
 * Missing and wrong credentials are both 401. Unconfigured is 503.
 */
export function archwayAuthDecision(header: string | null): AuthDecision {
  const creds = archwayCredentials();
  if (!creds) return { ok: false, status: 503, error: "Archway webhook is not configured." };
  const parsed = parseBasic(header);
  const userOk = safeEqual(parsed?.user ?? "", creds.user);
  const passOk = safeEqual(parsed?.pass ?? "", creds.pass);
  if (!parsed || !userOk || !passOk) return { ok: false, status: 401, error: "Unauthorized." };
  return { ok: true };
}

/** 24-character uppercase hex, the same shape a handheld EPC scan uses. */
export function normalizeArchwayEpc(value: string): string {
  const hex = value.trim().replace(/^0x/i, "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (!/^[0-9A-F]{24}$/.test(hex)) return "";
  return hex;
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function epcFromEvent(event: unknown): string {
  if (!event || typeof event !== "object" || Array.isArray(event)) return "";
  const record = event as Record<string, unknown>;
  const nested = record.tagInventoryEvent;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const fromNested = normalizeArchwayEpc(stringField((nested as Record<string, unknown>).epcHex));
    if (fromNested) return fromNested;
  }
  return normalizeArchwayEpc(stringField(record.epcHex));
}

function eventsFrom(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (!body || typeof body !== "object") return [];
  const record = body as Record<string, unknown>;
  if (Array.isArray(record.events)) return record.events;
  if (Array.isArray(record.tagInventoryEvents)) return record.tagInventoryEvents;
  return [body];
}

/** Impinj sends one event object or a batch. Repeats in the batch are counted, not returned twice. */
export function epcsFromArchwayPayload(body: unknown): { epcs: string[]; duplicates: number } {
  const epcs: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const event of eventsFrom(body)) {
    const epc = epcFromEvent(event);
    if (!epc) continue;
    if (seen.has(epc)) {
      duplicates += 1;
      continue;
    }
    seen.add(epc);
    epcs.push(epc);
  }
  return { epcs, duplicates };
}

function parseSession(raw: string): ArchwaySession | null {
  try {
    const value = JSON.parse(raw) as Partial<ArchwaySession> | null;
    if (!value || typeof value !== "object") return null;
    if (typeof value.id !== "string" || !value.id) return null;
    if (typeof value.orderId !== "string" || !value.orderId) return null;
    if (value.kind !== "pull" && value.kind !== "return") return null;
    if (typeof value.startedAt !== "string") return null;
    return {
      id: value.id,
      orderId: value.orderId,
      kind: value.kind,
      startedAt: value.startedAt,
      startedByEmail: typeof value.startedByEmail === "string" ? value.startedByEmail : "",
      startedByName: typeof value.startedByName === "string" && value.startedByName.trim() ? value.startedByName : "Archway",
      lastReadAt: typeof value.lastReadAt === "string" ? value.lastReadAt : null,
      readCount: typeof value.readCount === "number" && Number.isFinite(value.readCount) && value.readCount >= 0 ? Math.floor(value.readCount) : 0,
    };
  } catch {
    return null;
  }
}

export async function readArchwaySession(): Promise<ArchwaySession | null> {
  const raw = await store.get(ARCHWAY_SESSION_KEY);
  if (!raw) return null;
  const session = parseSession(raw);
  if (!session) {
    await store.del(ARCHWAY_SESSION_KEY);
    return null;
  }
  return session;
}

async function writeSession(session: ArchwaySession): Promise<void> {
  await store.set(ARCHWAY_SESSION_KEY, JSON.stringify(session), ARCHWAY_TTL_SECONDS);
}

function seenKey(sessionId: string, epc: string): string {
  return `warehouse:archway:seen:${sessionId}:${epc}`;
}

export function describeArchway(session: ArchwaySession | null, orderId: string, kind: ArchwayKind | null): ArchwayPublic {
  if (!session) {
    return { listening: false, readCount: 0, lastReadAt: null, startedAt: null, startedBy: null, other: null };
  }
  const here = kind !== null && session.orderId === orderId && session.kind === kind;
  if (!here) {
    return {
      listening: false,
      readCount: 0,
      lastReadAt: null,
      startedAt: null,
      startedBy: null,
      other: { orderId: session.orderId, kind: session.kind },
    };
  }
  return {
    listening: true,
    readCount: session.readCount,
    lastReadAt: session.lastReadAt,
    startedAt: session.startedAt,
    startedBy: session.startedByName,
    other: null,
  };
}

async function withArchwayLock<T>(fn: () => Promise<T>): Promise<T | "busy"> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 40 * attempt));
    const got = await store.setNx(ARCHWAY_LOCK_KEY, "1", 20);
    if (!got) continue;
    try {
      return await fn();
    } finally {
      await store.del(ARCHWAY_LOCK_KEY);
    }
  }
  return "busy";
}

function blankIngest(ignored: ArchwayIngestBody["ignored"]): { status: 200; body: ArchwayIngestBody } {
  return { status: 200, body: { ok: true, applied: 0, duplicates: 0, ignored } };
}

async function defaultLines(orderId: string): Promise<SheetLine[] | null> {
  const job = await loadJob(orderId);
  if (!job) return null;
  return sheetLinesForGroups(job.groups);
}

export async function startArchwaySession(input: {
  orderId: string;
  kind: ArchwayKind;
  actor: ArchwayActor;
  now?: Date;
}): Promise<{ session: ArchwaySession; replaced: { orderId: string; kind: ArchwayKind } | null }> {
  const sheet = await readSheet(input.orderId, input.kind);
  if (!sheet) throw new UserFacingError("Open the sheet before starting the archway.", 409);
  if (sheet.status === "complete") throw new UserFacingError("This sheet is already complete.", 409);
  if (sheet.status !== "active") throw new UserFacingError("Resume the sheet before starting the archway.", 409);

  const outcome = await withArchwayLock(async () => {
    const current = await readArchwaySession();
    if (current && current.orderId === input.orderId && current.kind === input.kind) {
      await writeSession(current);
      return { session: current, replaced: null as { orderId: string; kind: ArchwayKind } | null };
    }
    const now = input.now ?? new Date();
    const session: ArchwaySession = {
      id: randomUUID(),
      orderId: input.orderId,
      kind: input.kind,
      startedAt: now.toISOString(),
      startedByEmail: input.actor.email,
      startedByName: input.actor.name.trim() || "Archway",
      lastReadAt: null,
      readCount: 0,
    };
    await writeSession(session);
    const replaced = current ? { orderId: current.orderId, kind: current.kind } : null;
    return { session, replaced };
  });
  if (outcome === "busy") throw new UserFacingError("The archway is busy. Try again.", 503);
  return outcome;
}

export async function stopArchwaySession(input: {
  orderId: string;
  kind: ArchwayKind;
}): Promise<{ stopped: boolean; session: ArchwaySession | null }> {
  const outcome = await withArchwayLock(async () => {
    const current = await readArchwaySession();
    if (!current || current.orderId !== input.orderId || current.kind !== input.kind) {
      return { stopped: false, session: current };
    }
    await store.del(ARCHWAY_SESSION_KEY);
    return { stopped: true, session: null };
  });
  if (outcome === "busy") throw new UserFacingError("The archway is busy. Try again.", 503);
  return outcome;
}

/**
 * Apply a reader payload to the active sheet.
 * The same tag is claimed in Redis before any lookup, so a 3-antenna burst does not call Lasso once per read.
 * No Lasso write is made from this path.
 */
export async function ingestArchwayEvents(
  body: unknown,
  deps: ArchwayDeps = {},
): Promise<{ status: 200; body: ArchwayIngestBody }> {
  const parsed = epcsFromArchwayPayload(body);
  if (parsed.epcs.length === 0) return { status: 200, body: { ok: true, applied: 0, duplicates: parsed.duplicates, ignored: "empty" } };

  const existing = await readArchwaySession();
  if (!existing) return blankIngest("no-session");

  const linesFor = deps.linesFor ?? defaultLines;
  const now = () => deps.now?.() ?? new Date();
  const outcome = await withArchwayLock(() => applyClaimedReads(parsed, linesFor, deps, now));
  if (outcome === "busy") return blankIngest("busy");
  return outcome;
}

async function applyClaimedReads(
  parsed: { epcs: string[]; duplicates: number },
  linesFor: (orderId: string) => Promise<SheetLine[] | null>,
  deps: ArchwayDeps,
  now: () => Date,
): Promise<{ status: 200; body: ArchwayIngestBody }> {
  const session = await readArchwaySession();
  if (!session) return blankIngest("no-session");

  const sheet = await readSheet(session.orderId, session.kind);
  if (!sheet) return blankIngest("no-sheet");
  if (sheet.status !== "active") return blankIngest("sheet-not-active");

  const fresh: string[] = [];
  let duplicates = parsed.duplicates;
  for (const epc of parsed.epcs) {
    const claimed = await store.setNx(seenKey(session.id, epc), "1", ARCHWAY_TTL_SECONDS);
    if (!claimed) {
      duplicates += 1;
      continue;
    }
    fresh.push(epc);
  }

  const stamp = now();
  if (fresh.length === 0) {
    await writeSession({ ...session, lastReadAt: stamp.toISOString() });
    return { status: 200, body: { ok: true, applied: 0, duplicates } };
  }

  let lines: SheetLine[] | null;
  try {
    lines = await linesFor(session.orderId);
  } catch (error) {
    console.error("Archway sheet could not be loaded", error instanceof Error ? error.message : error);
    await Promise.all(fresh.map((epc) => store.del(seenKey(session.id, epc))));
    return { status: 200, body: { ok: true, applied: 0, duplicates } };
  }
  if (!lines) {
    await Promise.all(fresh.map((epc) => store.del(seenKey(session.id, epc))));
    return blankIngest("no-sheet");
  }

  const actor: SheetActor = {
    email: session.startedByEmail,
    name: session.startedByName,
    at: stamp.toISOString(),
  };
  let current = sheet;
  let applied = 0;
  for (const epc of fresh) {
    const scanned = await scanOneCode(current, lines, actor, epc, deps);
    if (scanned.transient) {
      await store.del(seenKey(session.id, epc));
      continue;
    }
    current = scanned.sheet;
    applied += 1;
  }
  if (current !== sheet) await saveSheet(current);
  await writeSession({ ...session, lastReadAt: stamp.toISOString(), readCount: session.readCount + applied });
  return { status: 200, body: { ok: true, applied, duplicates } };
}

export async function handleArchwayReads(request: Request, deps?: ArchwayDeps): Promise<Response> {
  const auth = archwayAuthDecision(request.headers.get("authorization"));
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  let body: unknown;
  try {
    const text = (await request.text()).replace(/^\uFEFF/, "").trim();
    body = text ? JSON.parse(text) : [];
  } catch {
    return json({ ok: false, error: "The archway payload was not valid JSON." }, 400);
  }
  const result = await ingestArchwayEvents(body, deps);
  return json(result.body, result.status);
}

export async function archwayView(orderId: string, kind: ArchwayKind, sheet: PullSheet, lines: SheetLine[]): Promise<{ view: PullView; archway: ArchwayPublic }> {
  const session = await readArchwaySession();
  return { view: buildPullView(sheet, lines), archway: describeArchway(session, orderId, kind) };
}
