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

/** Keeps the first start. A second tap does not overwrite who started the job. */
export async function recordStart(input: { orderId: string; kind: JobKind; email: string; name: string; at?: string }): Promise<JobStart> {
  const map = await readMap();
  const key = slot(input.orderId, input.kind);
  const existing = map[key];
  if (existing) return existing;
  const start: JobStart = {
    orderId: input.orderId,
    kind: input.kind,
    email: input.email,
    name: input.name,
    at: input.at ?? new Date().toISOString(),
  };
  map[key] = start;
  await store.set(KEY, JSON.stringify(map));
  return start;
}
