import { UserFacingError } from "../errors";
import { store } from "../store";
import {
  PL_INDEX_KEY,
  lassoEventIdFromUrl,
  parseProjectPl,
  parseProjectPlIndex,
  plEventKey,
  type ProjectPlIndex,
  type ProjectPlRecord,
} from "./pl";

/**
 * Reads crm:pl:* only. This feature never writes those keys and never writes crm:database.
 */

export type ProjectPlIndexLoad =
  | { status: "empty" }
  | { status: "ready"; index: ProjectPlIndex }
  | { status: "error"; message: string };

export type ProjectPlDealLoad =
  | { status: "empty" }
  | { status: "ready"; record: ProjectPlRecord }
  | { status: "error" };

export async function loadProjectPlIndex(): Promise<ProjectPlIndexLoad> {
  let raw: string | null;
  try {
    raw = await store.get(PL_INDEX_KEY);
  } catch (error) {
    const message = error instanceof UserFacingError ? error.message : "Project P&L could not be loaded.";
    return { status: "error", message };
  }
  if (!raw) return { status: "empty" };
  try {
    return { status: "ready", index: parseProjectPlIndex(JSON.parse(raw) as unknown) };
  } catch (error) {
    const message = error instanceof UserFacingError ? error.message : "Project P&L could not be read.";
    return { status: "error", message };
  }
}

export async function readProjectPlEvent(eventId: string): Promise<ProjectPlRecord | null> {
  const raw = await store.get(plEventKey(eventId));
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new UserFacingError("P&L data could not be read.", 500);
  }
  try {
    return parseProjectPl(parsed);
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

/** First CRM deal whose lassoUrl points at the event. Read-only. */
export async function loadDealIdsByLassoEvent(): Promise<Map<string, string>> {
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
    const links = new Map<string, string>();
    for (const deal of parsed.deals) {
      if (!deal || typeof deal !== "object") continue;
      const row = deal as { id?: unknown; lassoUrl?: unknown };
      if (typeof row.id !== "string" || typeof row.lassoUrl !== "string") continue;
      const eventId = lassoEventIdFromUrl(row.lassoUrl);
      if (!eventId || links.has(eventId)) continue;
      links.set(eventId, row.id);
    }
    return links;
  } catch {
    return new Map();
  }
}
