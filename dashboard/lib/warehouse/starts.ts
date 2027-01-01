import { UserFacingError } from "../errors";
import { store } from "../store";
import type { JobKind } from "./orders";

const LEGACY_KEY = "warehouse:job-starts";
const INDEX_KEY = "warehouse:job-starts:index";
const SAVE_TRIES = 12;

export type JobStart = {
  orderId: string;
  kind: JobKind;
  email: string;
  name: string;
  at: string;
};

type MapShape = Record<string, JobStart>;

function slot(orderId: string, kind: JobKind): string {
  return `${orderId}:${kind}`;
}

function startKey(id: string): string {
  return `warehouse:job-start:v1:${id}`;
}

function startRevKey(id: string): string {
  return `${startKey(id)}:rev`;
}

function clean(value: unknown): JobStart | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<JobStart>;
  if (typeof row.orderId !== "string" || (row.kind !== "pull" && row.kind !== "return")) return null;
  if (typeof row.email !== "string" || typeof row.name !== "string" || typeof row.at !== "string") return null;
  return { orderId: row.orderId, kind: row.kind, email: row.email, name: row.name, at: row.at };
}

async function readLegacyMap(): Promise<MapShape> {
  const raw = await store.get(LEGACY_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const map: MapShape = {};
    for (const [key, value] of Object.entries(parsed)) {
      const start = clean(value);
      if (start) map[key] = start;
    }
    return map;
  } catch {
    return {};
  }
}

async function readStartRecord(orderId: string, kind: JobKind): Promise<{ start: JobStart | null; rev: number; tombstone: boolean }> {
  const id = slot(orderId, kind);
  const raw = await store.get(startKey(id));
  const rev = await store.getRev(startRevKey(id));
  if (raw === "") return { start: null, rev, tombstone: true };
  if (raw) {
    try {
      return { start: clean(JSON.parse(raw) as unknown), rev, tombstone: false };
    } catch {
      return { start: null, rev, tombstone: false };
    }
  }
  const legacy = (await readLegacyMap())[id] ?? null;
  return { start: legacy, rev, tombstone: false };
}

export async function readStarts(orderId: string): Promise<{ pull?: JobStart; return?: JobStart }> {
  const [pull, ret] = await Promise.all([readStartRecord(orderId, "pull"), readStartRecord(orderId, "return")]);
  return {
    pull: pull.start ?? undefined,
    return: ret.start ?? undefined,
  };
}

export async function readAllStarts(): Promise<MapShape> {
  const map = await readLegacyMap();
  const slots = new Set([...Object.keys(map), ...(await store.smembers(INDEX_KEY))]);
  await Promise.all(
    [...slots].map(async (id) => {
      const raw = await store.get(startKey(id));
      if (raw === "") {
        delete map[id];
        return;
      }
      if (!raw) return;
      try {
        const start = clean(JSON.parse(raw) as unknown);
        if (start) map[id] = start;
      } catch {
        // Keep the older blob row when the per-job key cannot be read.
      }
    }),
  );
  return map;
}

/** A second tap clears the start. The record keeps who last turned it on, and when. */
export function applyStartToggle(
  map: MapShape,
  input: { orderId: string; kind: JobKind; email: string; name: string; at?: string },
): { map: MapShape; start: JobStart | null } {
  const key = slot(input.orderId, input.kind);
  const next = { ...map };
  if (next[key]) {
    delete next[key];
    return { map: next, start: null };
  }
  const start: JobStart = {
    orderId: input.orderId,
    kind: input.kind,
    email: input.email,
    name: input.name,
    at: input.at ?? new Date().toISOString(),
  };
  next[key] = start;
  return { map: next, start };
}

export async function toggleStart(input: { orderId: string; kind: JobKind; email: string; name: string; at?: string }): Promise<JobStart | null> {
  const id = slot(input.orderId, input.kind);
  for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
    const current = await readStartRecord(input.orderId, input.kind);
    const map: MapShape = current.start ? { [id]: current.start } : {};
    const result = applyStartToggle(map, input);
    const payload = result.start ? JSON.stringify(result.start) : "";
    if (await store.cas(startKey(id), startRevKey(id), current.rev, payload)) {
      await store.sadd(INDEX_KEY, id);
      return result.start;
    }
  }
  throw new UserFacingError("Someone else updated this job at the same time. Try again.", 409);
}
