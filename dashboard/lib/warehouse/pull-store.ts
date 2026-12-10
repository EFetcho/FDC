import { store } from "../store";
import type { JobKind } from "./orders";
import type { PullSheet, SheetStatus } from "./pull-sheet";

const KEY = "warehouse:pull-sheets";

export function sheetSlot(orderId: string, kind: JobKind): string {
  return `${orderId}:${kind}`;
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

async function readMap(): Promise<Record<string, PullSheet>> {
  const raw = await store.get(KEY);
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

export async function readAllSheets(): Promise<Record<string, PullSheet>> {
  return readMap();
}

export async function readSheet(orderId: string, kind: JobKind): Promise<PullSheet | null> {
  const map = await readMap();
  return map[sheetSlot(orderId, kind)] ?? null;
}

export async function saveSheet(sheet: PullSheet): Promise<void> {
  const map = await readMap();
  map[sheetSlot(sheet.orderId, sheet.kind)] = sheet;
  await store.set(KEY, JSON.stringify(map));
}
