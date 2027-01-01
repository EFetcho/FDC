import demoIndex from "../../fixtures/crm-pl-demo-index.json";
import { demoMode } from "../config";
import { demoProjectPlEvent, demoProjectPlEventIds } from "./demo-pl";
import { UserFacingError } from "../errors";
import { store } from "../store";
import {
  PL_INDEX_KEY,
  PL_STATUS_OVERRIDES_KEY,
  lassoEventIdFromUrl,
  parseProjectPl,
  parseProjectPlIndex,
  plEventKey,
  type ProjectPlIndex,
  type ProjectPlRecord,
  type ProjectPlStatus,
} from "./pl";
import {
  applyIndexStatusOverrides,
  applyRecordStatusOverride,
  nextCloseOutStatus,
  parseProjectPlStatus,
  parseStatusOverrides,
  withStatusOverride,
  type ProjectPlStatusOverrides,
} from "./pl-status";

export type ProjectPlIndexLoad =
  | { status: "empty" }
  | { status: "ready"; index: ProjectPlIndex }
  | { status: "error"; message: string };

export type ProjectPlDealLoad =
  | { status: "empty" }
  | { status: "ready"; record: ProjectPlRecord }
  | { status: "error" };

function sampleAfterStoreError(): boolean {
  return demoMode() || process.env.NODE_ENV !== "production";
}

async function seedDemoProjectPl(): Promise<void> {
  if (!demoMode()) return;
  const index = await store.get(PL_INDEX_KEY);
  if (!index) await store.set(PL_INDEX_KEY, JSON.stringify(demoIndex));
  for (const eventId of demoProjectPlEventIds()) {
    const event = await store.get(plEventKey(eventId));
    const fixture = demoProjectPlEvent(eventId);
    if (!event && fixture) await store.set(plEventKey(eventId), JSON.stringify(fixture));
  }
}

export async function readStatusOverrides(): Promise<ProjectPlStatusOverrides> {
  try {
    const raw = await store.get(PL_STATUS_OVERRIDES_KEY);
    if (!raw) return {};
    return parseStatusOverrides(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

async function readIndexRaw(): Promise<string | null> {
  try {
    await seedDemoProjectPl();
    return await store.get(PL_INDEX_KEY);
  } catch (error) {
    if (sampleAfterStoreError() && demoMode()) return JSON.stringify(demoIndex);
    throw error;
  }
}

export async function loadProjectPlIndex(): Promise<ProjectPlIndexLoad> {
  let raw: string | null;
  try {
    raw = await readIndexRaw();
  } catch (error) {
    const message = error instanceof UserFacingError ? error.message : "Project P&L could not be loaded.";
    return { status: "error", message };
  }
  if (!raw) {
    if (demoMode()) raw = JSON.stringify(demoIndex);
    else return { status: "empty" };
  }
  try {
    const index = parseProjectPlIndex(JSON.parse(raw) as unknown);
    const overrides = await readStatusOverrides();
    return { status: "ready", index: applyIndexStatusOverrides(index, overrides) };
  } catch (error) {
    const message = error instanceof UserFacingError ? error.message : "Project P&L could not be read.";
    return { status: "error", message };
  }
}

export async function readProjectPlEvent(eventId: string): Promise<ProjectPlRecord | null> {
  await seedDemoProjectPl();
  const raw = await store.get(plEventKey(eventId));
  if (!raw) {
    const fixture = demoMode() ? demoProjectPlEvent(eventId) : null;
    if (fixture) {
      const record = parseProjectPl(fixture);
      return applyRecordStatusOverride(record, await readStatusOverrides());
    }
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new UserFacingError("P&L data could not be read.", 500);
  }
  try {
    const record = parseProjectPl(parsed);
    return applyRecordStatusOverride(record, await readStatusOverrides());
  } catch (error) {
    if (error instanceof UserFacingError) throw new UserFacingError(error.message, 500);
    throw new UserFacingError("P&L data could not be read.", 500);
  }
}

export async function loadProjectPlForDeal(lassoUrl: string): Promise<ProjectPlDealLoad> {
  const eventId = lassoEventIdFromUrl(lassoUrl);
  if (!eventId) return { status: "empty" };
  try {
    const record = await readProjectPlEvent(eventId);
    if (!record) return { status: "empty" };
    return { status: "ready", record };
  } catch {
    return { status: "error" };
  }
}

async function writeIndexStatus(index: ProjectPlIndex, lassoEventId: string, status: ProjectPlStatus): Promise<ProjectPlIndex> {
  const events = index.events.map((event) => (event.lassoEventId === lassoEventId ? { ...event, status } : event));
  if (!events.some((event) => event.lassoEventId === lassoEventId)) {
    throw new UserFacingError("That project is not on the P&L list.", 404);
  }
  const next = { ...index, events };
  await store.set(PL_INDEX_KEY, JSON.stringify(next));
  return next;
}

async function writeEventStatus(lassoEventId: string, status: ProjectPlStatus): Promise<void> {
  const raw = await store.get(plEventKey(lassoEventId));
  if (!raw) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new UserFacingError("P&L data could not be read.", 500);
  }
  const record = parseProjectPl(parsed);
  await store.set(plEventKey(lassoEventId), JSON.stringify({ ...record, status }));
}

/**
 * Marks a project Final or reopens it. Writes the event, the index, and
 * crm:pl:status-overrides so a later box sync cannot undo the owner's close-out.
 */
export async function setProjectPlStatus(input: {
  lassoEventId: string;
  status: unknown;
  updatedBy: string;
}): Promise<{ lassoEventId: string; status: ProjectPlStatus; updatedAt: string }> {
  await seedDemoProjectPl();
  const requested = parseProjectPlStatus(input.status);
  const loaded = await loadProjectPlIndex();
  if (loaded.status === "error") throw new UserFacingError(loaded.message, 500);
  if (loaded.status === "empty") throw new UserFacingError("That project is not on the P&L list.", 404);
  const current = loaded.index.events.find((event) => event.lassoEventId === input.lassoEventId);
  if (!current) throw new UserFacingError("That project is not on the P&L list.", 404);
  const status = nextCloseOutStatus(current.status, requested);
  const updatedAt = new Date().toISOString();

  const rawIndex = await store.get(PL_INDEX_KEY);
  const storedIndex = rawIndex ? parseProjectPlIndex(JSON.parse(rawIndex) as unknown) : loaded.index;
  await writeIndexStatus(storedIndex, input.lassoEventId, status);
  await writeEventStatus(input.lassoEventId, status);

  const overridesKey = PL_STATUS_OVERRIDES_KEY;
  const overridesRevKey = `${PL_STATUS_OVERRIDES_KEY}:rev`;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const rev = await store.getRev(overridesRevKey);
    const overrides = withStatusOverride(await readStatusOverrides(), input.lassoEventId, status, input.updatedBy, updatedAt);
    if (await store.cas(overridesKey, overridesRevKey, rev, JSON.stringify(overrides))) {
      return { lassoEventId: input.lassoEventId, status, updatedAt };
    }
  }
  throw new UserFacingError("Someone else updated project status at the same time. Try again.", 409);
}

export function projectPlShowNames(index: ProjectPlIndex): string[] {
  return index.events.map((event) => event.eventName);
}

export type PlDealLink = { id: string; eventName: string };

/** Every CRM deal whose lassoUrl points at the event, in stored order. Read-only. */
export async function loadDealIdsByLassoEvent(): Promise<Map<string, PlDealLink[]>> {
  let raw: string | null;
  try {
    raw = await store.get("crm:database");
  } catch {
    return new Map();
  }
  if (!raw) return new Map();
  try {
    const parsed = JSON.parse(raw) as { deals?: unknown };
    if (!Array.isArray(parsed.deals)) return new Map();
    const links = new Map<string, PlDealLink[]>();
    for (const deal of parsed.deals) {
      if (!deal || typeof deal !== "object") continue;
      const row = deal as { id?: unknown; lassoUrl?: unknown; eventName?: unknown };
      if (typeof row.id !== "string" || typeof row.lassoUrl !== "string") continue;
      const eventId = lassoEventIdFromUrl(row.lassoUrl);
      if (!eventId) continue;
      const list = links.get(eventId) ?? [];
      if (list.some((item) => item.id === row.id)) continue;
      const eventName = typeof row.eventName === "string" && row.eventName.trim() ? row.eventName.trim() : row.id;
      list.push({ id: row.id, eventName });
      links.set(eventId, list);
    }
    return links;
  } catch {
    return new Map();
  }
}
