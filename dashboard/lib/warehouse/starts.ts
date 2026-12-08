import { store } from "../store";
import type { JobKind } from "./orders";

const KEY = "warehouse:job-starts";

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

async function readMap(): Promise<MapShape> {
  const raw = await store.get(KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as MapShape;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function readStarts(orderId: string): Promise<{ pull?: JobStart; return?: JobStart }> {
  const map = await readMap();
  return {
    pull: map[slot(orderId, "pull")],
    return: map[slot(orderId, "return")],
  };
}

export async function readAllStarts(): Promise<MapShape> {
  return readMap();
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
  const current = await readMap();
  const result = applyStartToggle(current, input);
  await store.set(KEY, JSON.stringify(result.map));
  return result.start;
}
