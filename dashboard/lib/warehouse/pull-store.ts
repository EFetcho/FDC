import { UserFacingError } from "../errors";
import { store } from "../store";
import type { JobKind } from "./orders";
import type { PullSheet, SheetStatus } from "./pull-sheet";

/** Older deployments stored every sheet in this one blob. Reads still fall back to it. */
const LEGACY_KEY = "warehouse:pull-sheets";
const INDEX_KEY = "warehouse:pull-sheets:index";
const SAVE_TRIES = 12;

export function sheetSlot(orderId: string, kind: JobKind): string {
  return `${orderId}:${kind}`;
}

function sheetKey(slot: string): string {
  return `warehouse:pull-sheet:v1:${slot}`;
}

function sheetRevKey(slot: string): string {
  return `${sheetKey(slot)}:rev`;
}

function asStatus(value: unknown): SheetStatus | null {
  if (value === "active" || value === "paused" || value === "complete") return value;
  return null;
}

function clean(value: unknown): PullSheet | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<PullSheet>;
  const status = asStatus(row.status);
  if (!status || (row.kind !== "pull" && row.kind !== "return") || typeof row.orderId !== "string") return null;
  return {
    orderId: row.orderId,
    kind: row.kind,
    status,
    seq: typeof row.seq === "number" && row.seq > 0 ? row.seq : 1,
    scans: Array.isArray(row.scans) ? row.scans : [],
    unmatched: Array.isArray(row.unmatched) ? row.unmatched : [],
    errors: Array.isArray(row.errors) ? row.errors : [],
    adds: Array.isArray(row.adds) ? row.adds : [],
    overrides: Array.isArray(row.overrides) ? row.overrides : [],
    duplicateCount: typeof row.duplicateCount === "number" ? row.duplicateCount : 0,
    pausedAt: typeof row.pausedAt === "string" ? row.pausedAt : undefined,
    completedAt: typeof row.completedAt === "string" ? row.completedAt : undefined,
    completedByEmail: typeof row.completedByEmail === "string" ? row.completedByEmail : undefined,
    completedByName: typeof row.completedByName === "string" ? row.completedByName : undefined,
  };
}

function parseSheet(raw: string | null): PullSheet | null {
  if (!raw) return null;
  try {
    return clean(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

async function readLegacyMap(): Promise<Record<string, PullSheet>> {
  const raw = await store.get(LEGACY_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const map: Record<string, PullSheet> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const sheet = clean(value);
      if (sheet) map[key] = sheet;
    }
    return map;
  } catch {
    return {};
  }
}

type SheetRecord = { sheet: PullSheet | null; rev: number };

async function readRecord(orderId: string, kind: JobKind): Promise<SheetRecord> {
  const slot = sheetSlot(orderId, kind);
  const raw = await store.get(sheetKey(slot));
  const sheet = parseSheet(raw);
  if (sheet) return { sheet, rev: await store.getRev(sheetRevKey(slot)) };
  const legacy = (await readLegacyMap())[slot] ?? null;
  return { sheet: legacy, rev: await store.getRev(sheetRevKey(slot)) };
}

async function writeRecord(sheet: PullSheet, expectedRev: number): Promise<boolean> {
  const slot = sheetSlot(sheet.orderId, sheet.kind);
  const saved = await store.cas(sheetKey(slot), sheetRevKey(slot), expectedRev, JSON.stringify(sheet));
  if (saved) await store.sadd(INDEX_KEY, slot);
  return saved;
}

export async function readAllSheets(): Promise<Record<string, PullSheet>> {
  const map = await readLegacyMap();
  const slots = new Set([...Object.keys(map), ...(await store.smembers(INDEX_KEY))]);
  await Promise.all(
    [...slots].map(async (slot) => {
      const sheet = parseSheet(await store.get(sheetKey(slot)));
      if (sheet) map[slot] = sheet;
    }),
  );
  return map;
}

export async function readSheet(orderId: string, kind: JobKind): Promise<PullSheet | null> {
  return (await readRecord(orderId, kind)).sheet;
}

export async function saveSheet(sheet: PullSheet): Promise<void> {
  const slot = sheetSlot(sheet.orderId, sheet.kind);
  await store.replace(sheetKey(slot), sheetRevKey(slot), JSON.stringify(sheet));
  await store.sadd(INDEX_KEY, slot);
}

/** Opens a sheet once. A second opener keeps the sheet that landed first. */
export async function createSheetIfMissing(sheet: PullSheet): Promise<PullSheet> {
  const existing = await readSheet(sheet.orderId, sheet.kind);
  if (existing) return existing;
  const slot = sheetSlot(sheet.orderId, sheet.kind);
  const saved = await store.cas(sheetKey(slot), sheetRevKey(slot), 0, JSON.stringify(sheet));
  if (saved) {
    await store.sadd(INDEX_KEY, slot);
    return sheet;
  }
  return (await readSheet(sheet.orderId, sheet.kind)) ?? sheet;
}

/**
 * Re-reads the latest sheet, applies `change`, and retries when another save landed first.
 * Two people scanning different jobs, or the same job, no longer overwrite each other.
 */
export async function mutateSheet<T>(
  orderId: string,
  kind: JobKind,
  change: (sheet: PullSheet) => { sheet: PullSheet; result: T } | Promise<{ sheet: PullSheet; result: T }>,
): Promise<{ sheet: PullSheet; result: T }> {
  for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
    const current = await readRecord(orderId, kind);
    if (!current.sheet) throw new UserFacingError("Open the sheet before scanning.", 409);
    const next = await change(current.sheet);
    if (await writeRecord(next.sheet, current.rev)) return next;
  }
  throw new UserFacingError("Someone else saved this sheet at the same time. Try again.", 409);
}
