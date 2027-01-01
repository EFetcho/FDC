import { UserFacingError, friendlyError } from "../errors";
import { store } from "../store";
import { dateKey } from "../time";
import { lassoV1Base, readEventInfo } from "../warehouse/events";
import { lassoBase, lassoConfigured, lassoList, lassoRequest } from "../warehouse/lasso";
import { instantFrom, ORDER_STATUS, readStatusId, statusLabel } from "../warehouse/orders";
import { applyEdits, calculatePackage, suggestAnswers } from "./calculate";
import { readShowPlan } from "./plan-store";
import { groupRooms } from "./rooms";
import { SAMPLE_ORDER_ID, sampleGeneralSessionGroups, sampleGroups, sampleShows } from "./sample";
import {
  CABLE_DETAIL_TTL,
  CABLE_LIST_KEY,
  CABLE_LIST_LOCK,
  CABLE_LIST_STALE_KEY,
  CABLE_LIST_TTL,
  CABLE_ORDERS_KEY,
  CABLE_ORDERS_STALE_KEY,
  CABLE_STALE_TTL,
  cableDetailKey,
  deferAfterResponse,
  type CableCache,
  type DeferFn,
} from "./show-cache";
import type { CablePackage, GearLine, ParsedRoom, RawGroup, RoomAnswers, ShowSummary } from "./types";

type ListFn = (path: string, query?: Record<string, string>) => Promise<unknown[]>;
type GetFn = (url: string) => Promise<{ status: number; body: unknown } | null>;

export type ShowLoader = {
  list?: ListFn;
  get?: GetFn;
  now?: () => Date;
  cache?: CableCache;
  defer?: DeferFn;
  refresh?: boolean;
};

type CachedOrders = { rows: unknown[]; fetchedAt: string };
type CachedShows = { todayKey: string; shows: ShowSummary[]; fetchedAt: string; warning?: string };
type CachedDetail = {
  order: Record<string, unknown>;
  event: { name: string; begin: string; end: string; client: string; venue: string };
  groups: unknown[];
  lines: unknown[];
  fetchedAt: string;
};

const EVENT_TTL = 600;
const EVENT_LOOKUP_LIMIT = 6;
const refreshing = new Set<string>();

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function schedule(record: Record<string, unknown>, keys: string[]): string {
  const dates = asRecord(record.schedule_dates);
  for (const key of keys) {
    const fromSchedule = dates ? text(dates[key]) : "";
    if (fromSchedule) return fromSchedule;
    const top = text(record[key]);
    if (top) return top;
  }
  return "";
}

export function summarizeOrder(value: unknown): ShowSummary | null {
  const record = asRecord(value);
  if (!record) return null;
  const orderId = text(record.id);
  const statusId = readStatusId(record);
  if (!orderId || statusId !== ORDER_STATUS.confirmed) return null;
  const event = record.event;
  const eventId = typeof event === "number" ? String(event) : text(event) || text(record.event_id);
  return {
    orderId,
    orderName: text(record.name) || `Order ${orderId}`,
    eventId,
    eventName: text(record.event_name) || text(record.name) || `Order ${orderId}`,
    client: text(record.client_name) || "Client not set",
    statusLabel: statusLabel(statusId),
    dateBegin: "",
    dateEnd: "",
    leavesAt: schedule(record, ["leaves", "load_in", "leave"]),
    returnAt: schedule(record, ["return", "pick_up", "load_out"]),
    total: num(record.list_price),
    locked: record.charge_total_locked === true,
    venue: text(record.venue_name) || text(record.venue),
  };
}

/** Civil date in Indianapolis. UTC timestamps are not sliced, so an evening return stays on the local day. */
export function showDateKey(value: string): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const instant = instantFrom(value);
  if (!instant) {
    const key = value.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
  }
  return dateKey(instant);
}

/**
 * Keep a confirmed show until its event or gear return is over.
 * Leave dates alone are not enough: gear often leaves before the event day.
 */
export function stillUpcoming(show: ShowSummary, today: string): boolean {
  const end = show.dateEnd || show.returnAt || show.dateBegin || show.leavesAt;
  const key = showDateKey(end);
  if (!key) return true;
  return key >= today;
}

function parseOrders(raw: string | null): CachedOrders | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedOrders;
    if (!parsed || !Array.isArray(parsed.rows) || typeof parsed.fetchedAt !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseShows(raw: string | null): CachedShows | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedShows;
    if (!parsed || typeof parsed.todayKey !== "string" || typeof parsed.fetchedAt !== "string" || !Array.isArray(parsed.shows)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseDetail(raw: string | null): CachedDetail | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedDetail;
    if (!parsed || !parsed.order || typeof parsed.order !== "object" || !Array.isArray(parsed.groups) || !Array.isArray(parsed.lines)) {
      return null;
    }
    if (!parsed.event || typeof parsed.event !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function usingLiveCache(deps?: ShowLoader): boolean {
  return !deps?.list && !deps?.get;
}

function cacheOf(deps?: ShowLoader): CableCache {
  return deps?.cache ?? store;
}

function deferOf(deps?: ShowLoader): DeferFn {
  return deps?.defer ?? deferAfterResponse;
}

async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      await run(items[current] as T);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

async function loadOrderRows(deps: ShowLoader | undefined, refresh: boolean): Promise<{ rows: unknown[]; fetchedAt: string; warning?: string }> {
  const list = deps?.list ?? ((path: string, query?: Record<string, string>) => lassoList(path, query, { complete: true }));
  const cache = usingLiveCache(deps) || deps?.cache ? cacheOf(deps) : null;
  if (cache && !refresh) {
    const cached = parseOrders(await cache.get(CABLE_ORDERS_KEY));
    if (cached) return cached;
  }
  try {
    const rows = await list("/orders");
    const payload = { rows, fetchedAt: new Date().toISOString() };
    if (cache) {
      await cache.set(CABLE_ORDERS_KEY, JSON.stringify(payload), CABLE_LIST_TTL);
      await cache.set(CABLE_ORDERS_STALE_KEY, JSON.stringify(payload), CABLE_STALE_TTL);
    }
    return payload;
  } catch (error) {
    if (cache) {
      const stale = parseOrders(await cache.get(CABLE_ORDERS_STALE_KEY));
      if (stale) {
        return {
          ...stale,
          warning: `${friendlyError(error, "Lasso didn't answer.")} Showing the last saved list.`,
        };
      }
    }
    throw error;
  }
}

async function fillEventDates(shows: ShowSummary[], get: GetFn, cacheEvents: boolean): Promise<void> {
  await pool(shows, EVENT_LOOKUP_LIMIT, async (show) => {
    if (!show.eventId) return;
    const event = await eventDates(show.eventId, get, cacheEvents);
    if (event.name) show.eventName = event.name;
    if (event.client) show.client = event.client;
    if (event.begin) show.dateBegin = event.begin;
    if (event.end) show.dateEnd = event.end;
    if (event.venue) show.venue = event.venue;
  });
}

async function buildShowList(deps: ShowLoader | undefined, refresh: boolean): Promise<CachedShows> {
  const today = dateKey(deps?.now?.() ?? new Date());
  const loaded = await loadOrderRows(deps, refresh);
  const get = deps?.get ?? ((url: string) => lassoRequest(url, { method: "GET" }));
  const shows = loaded.rows.map(summarizeOrder).filter((show): show is ShowSummary => Boolean(show));
  await fillEventDates(shows, get, usingLiveCache(deps));
  const upcoming = shows
    .filter((show) => stillUpcoming(show, today))
    .sort((a, b) => (a.dateBegin || a.leavesAt).localeCompare(b.dateBegin || b.leavesAt) || a.eventName.localeCompare(b.eventName));
  return {
    todayKey: today,
    shows: upcoming,
    fetchedAt: loaded.fetchedAt,
    warning: loaded.warning,
  };
}

async function saveShowList(cache: CableCache, saved: CachedShows): Promise<void> {
  const body = JSON.stringify(saved);
  await cache.set(CABLE_LIST_KEY, body, CABLE_LIST_TTL);
  if (!saved.warning) await cache.set(CABLE_LIST_STALE_KEY, body, CABLE_STALE_TTL);
}

function scheduleShowRefresh(deps: ShowLoader | undefined): void {
  const cache = cacheOf(deps);
  if (refreshing.has(CABLE_LIST_KEY)) return;
  refreshing.add(CABLE_LIST_KEY);
  const run = async () => {
    try {
      if (cache.setNx) {
        const locked = await cache.setNx(CABLE_LIST_LOCK, "1", CABLE_LIST_TTL);
        if (!locked) return;
      }
      const saved = await buildShowList(deps, true);
      if (!saved.warning) await saveShowList(cache, saved);
    } catch (error) {
      console.error("Cable show list could not be refreshed", error instanceof Error ? error.message : error);
    } finally {
      refreshing.delete(CABLE_LIST_KEY);
      if (cache.del) await cache.del(CABLE_LIST_LOCK).catch(() => undefined);
    }
  };
  try {
    deferOf(deps)(run);
  } catch (error) {
    refreshing.delete(CABLE_LIST_KEY);
    throw error;
  }
}

export async function listConfirmedShows(deps?: ShowLoader): Promise<{ shows: ShowSummary[]; sample: boolean; warning?: string; fetchedAt?: string }> {
  if (!deps?.list && !lassoConfigured()) return { shows: sampleShows(), sample: true };
  const live = usingLiveCache(deps) || Boolean(deps?.cache);
  const today = dateKey(deps?.now?.() ?? new Date());
  if (live && !deps?.refresh) {
    const cache = cacheOf(deps);
    const cached = parseShows(await cache.get(CABLE_LIST_KEY));
    if (cached && cached.todayKey === today) {
      scheduleShowRefresh(deps);
      return { shows: cached.shows, sample: false, warning: cached.warning, fetchedAt: cached.fetchedAt };
    }
    try {
      const saved = await buildShowList(deps, false);
      await saveShowList(cache, saved);
      return { shows: saved.shows, sample: false, warning: saved.warning, fetchedAt: saved.fetchedAt };
    } catch (error) {
      const stale = parseShows(await cache.get(CABLE_LIST_STALE_KEY));
      if (stale) {
        return {
          shows: stale.shows.filter((show) => stillUpcoming(show, today)),
          sample: false,
          fetchedAt: stale.fetchedAt,
          warning: `${friendlyError(error, "Lasso didn't answer.")} Showing the last saved list.`,
        };
      }
      throw error;
    }
  }
  const saved = await buildShowList(deps, Boolean(deps?.refresh));
  return { shows: saved.shows, sample: false, warning: saved.warning, fetchedAt: saved.fetchedAt };
}

function parseLine(value: unknown, groupName: string): GearLine | null {
  const record = asRecord(value);
  if (!record) return null;
  const product = record.product;
  const productId = typeof product === "number" ? String(product) : text(product) || text(record.product_id);
  const name = text(record.product_name) || text(record.name) || (productId ? `Product ${productId}` : "");
  const quantity = num(record.quantity) ?? 1;
  if (!name || quantity <= 0) return null;
  const group = record.order_group;
  const groupId = typeof group === "number" ? String(group) : text(group) || text(record.order_group_id) || "ungrouped";
  return {
    productId,
    name,
    quantity,
    quoteOnly: record.quote_only === true,
    internalOnly: record.internal_only === true,
    groupId,
    groupName,
  };
}

export type RoomView = {
  room: ParsedRoom;
  answers: RoomAnswers;
  pkg: CablePackage;
  saved: boolean;
};

export type ShowDetail = {
  show: ShowSummary;
  rooms: RoomView[];
  sample: boolean;
};

async function readOrder(orderId: string, get: GetFn): Promise<Record<string, unknown>> {
  const page = await get(`${lassoBase()}/orders/${encodeURIComponent(orderId)}`);
  if (!page || page.status < 200 || page.status >= 300) throw new UserFacingError("Lasso did not return that order.", 502);
  const record = asRecord(page.body);
  if (!record) throw new UserFacingError("Lasso did not return that order.", 502);
  return record;
}

function venueFrom(data: Record<string, unknown> | null): string {
  if (!data) return "";
  const venue = data.venue;
  if (typeof venue === "string" && venue.trim()) return venue.trim();
  const nested = asRecord(venue);
  if (nested) return text(nested.name) || text(nested.display_name);
  return text(data.venue_name);
}

async function eventDates(
  eventId: string,
  get: GetFn,
  cacheEvents: boolean,
): Promise<{ name: string; begin: string; end: string; client: string; venue: string }> {
  if (!eventId) return { name: "", begin: "", end: "", client: "", venue: "" };
  const cacheKey = `warehouse:lasso:events:v1:${eventId}`;
  let page: { status: number; body: unknown } | null = null;
  if (cacheEvents) {
    const raw = await store.get(cacheKey);
    if (raw) {
      try {
        const cached = JSON.parse(raw) as { status?: number; body?: unknown };
        if (typeof cached.status === "number") page = { status: cached.status, body: cached.body ?? null };
      } catch {
        page = null;
      }
    }
  }
  if (!page) {
    page = await get(`${lassoV1Base()}/events/${encodeURIComponent(eventId)}`);
    if (cacheEvents && page && page.status >= 200 && page.status < 300) {
      await store.set(cacheKey, JSON.stringify({ status: page.status, body: page.body }), EVENT_TTL).catch(() => undefined);
    }
  }
  if (!page || page.status < 200 || page.status >= 300) return { name: "", begin: "", end: "", client: "", venue: "" };
  const info = readEventInfo(page.body);
  const record = asRecord(page.body);
  const data = record && asRecord(record.data) ? asRecord(record.data) : record;
  return {
    name: info?.name ?? "",
    begin: data ? text(data.date_begin) : "",
    end: data ? text(data.date_end) : "",
    client: info?.clientName ?? "",
    venue: venueFrom(data),
  };
}

function roomsFromRows(
  groupRows: unknown[],
  lineRows: unknown[],
  savedRooms: Record<string, { answers: RoomAnswers; overrides: Parameters<typeof applyEdits>[1]; customLines: Parameters<typeof applyEdits>[2] }>,
): RoomView[] {
  const names = new Map<string, string>();
  for (const row of groupRows) {
    const record = asRecord(row);
    if (!record) continue;
    const id = text(record.id);
    const name = text(record.name);
    if (id && name) names.set(id, name);
  }
  const grouped = new Map<string, RawGroup>();
  for (const [id, name] of names) grouped.set(id, { id, name, lines: [] });
  for (const row of lineRows) {
    const record = asRecord(row);
    if (!record) continue;
    const groupValue = record.order_group;
    const groupId = typeof groupValue === "number" ? String(groupValue) : text(groupValue) || "ungrouped";
    const groupName = names.get(groupId) || "Ungrouped";
    const parsed = parseLine(row, groupName);
    if (!parsed) continue;
    const bucket = grouped.get(groupId) ?? { id: groupId, name: groupName, lines: [] };
    bucket.lines.push(parsed);
    grouped.set(groupId, bucket);
  }
  return buildRooms([...grouped.values()], savedRooms);
}

function buildRooms(groups: RawGroup[], savedRooms: Record<string, { answers: RoomAnswers; overrides: Parameters<typeof applyEdits>[1]; customLines: Parameters<typeof applyEdits>[2] }>): RoomView[] {
  return groupRooms(groups).map((room) => {
    const saved = savedRooms[room.id];
    const answers = saved?.answers ?? suggestAnswers(room);
    const calculated = calculatePackage(room, answers);
    const pkg = saved ? applyEdits(calculated, saved.overrides ?? [], saved.customLines ?? []) : calculated;
    return { room, answers, pkg, saved: Boolean(saved) };
  });
}

function summaryFromCache(detail: CachedDetail): ShowSummary | null {
  const summary = summarizeOrder(detail.order);
  if (!summary) return null;
  summary.eventName = detail.event.name || summary.eventName;
  summary.client = detail.event.client || summary.client;
  summary.dateBegin = detail.event.begin;
  summary.dateEnd = detail.event.end;
  summary.venue = detail.event.venue || summary.venue;
  return summary;
}

async function fetchDetail(orderId: string, deps?: ShowLoader): Promise<CachedDetail> {
  const list = deps?.list ?? ((path: string, query?: Record<string, string>) => lassoList(path, query));
  const get = deps?.get ?? ((url: string) => lassoRequest(url, { method: "GET" }));
  const cacheEvents = usingLiveCache(deps);
  const order = await readOrder(orderId, get);
  const summary = summarizeOrder(order);
  if (!summary) throw new UserFacingError("That order is not a confirmed gear order.", 404);
  const [event, groups, lines] = await Promise.all([
    eventDates(summary.eventId, get, cacheEvents),
    list("/order_groups", { order: orderId }),
    list("/order_line_items", { order: orderId }),
  ]);
  return { order, event, groups, lines, fetchedAt: new Date().toISOString() };
}

async function readDetailCache(orderId: string, cache: CableCache, stale: boolean): Promise<CachedDetail | null> {
  return parseDetail(await cache.get(cableDetailKey(orderId, stale)));
}

async function writeDetailCache(orderId: string, cache: CableCache, detail: CachedDetail): Promise<void> {
  const body = JSON.stringify(detail);
  await cache.set(cableDetailKey(orderId), body, CABLE_DETAIL_TTL);
  await cache.set(cableDetailKey(orderId, true), body, CABLE_STALE_TTL);
}

function scheduleDetailRefresh(orderId: string, deps?: ShowLoader): void {
  const key = cableDetailKey(orderId);
  if (refreshing.has(key)) return;
  refreshing.add(key);
  const run = async () => {
    try {
      const detail = await fetchDetail(orderId, deps);
      await writeDetailCache(orderId, cacheOf(deps), detail);
    } catch (error) {
      console.error("Cable show detail could not be refreshed", error instanceof Error ? error.message : error);
    } finally {
      refreshing.delete(key);
    }
  };
  try {
    deferOf(deps)(run);
  } catch (error) {
    refreshing.delete(key);
    throw error;
  }
}

export async function loadShowDetail(orderId: string, deps?: ShowLoader): Promise<ShowDetail> {
  const plan = await readShowPlan(orderId).catch(() => ({ orderId, rooms: {}, pushedLineIds: {}, updatedAt: "" }));
  const sample = sampleShows().find((item) => item.orderId === orderId);
  if (sample && (!deps?.list || !lassoConfigured() || orderId === SAMPLE_ORDER_ID || orderId === "sample-gs")) {
    const groups = orderId === "sample-gs" ? sampleGeneralSessionGroups() : sampleGroups();
    return { show: sample, rooms: buildRooms(groups, plan.rooms), sample: true };
  }
  if (!deps?.list && !lassoConfigured()) {
    const show = sampleShows()[0];
    return { show, rooms: buildRooms(sampleGroups(), plan.rooms), sample: true };
  }

  const live = usingLiveCache(deps) || Boolean(deps?.cache);
  if (live && !deps?.refresh) {
    const cache = cacheOf(deps);
    const cached = await readDetailCache(orderId, cache, false);
    if (cached) {
      const show = summaryFromCache(cached);
      if (show) {
        scheduleDetailRefresh(orderId, deps);
        return { show, rooms: roomsFromRows(cached.groups, cached.lines, plan.rooms), sample: false };
      }
    }
    try {
      const detail = await fetchDetail(orderId, deps);
      await writeDetailCache(orderId, cache, detail);
      const show = summaryFromCache(detail);
      if (!show) throw new UserFacingError("That order is not a confirmed gear order.", 404);
      return { show, rooms: roomsFromRows(detail.groups, detail.lines, plan.rooms), sample: false };
    } catch (error) {
      const stale = await readDetailCache(orderId, cache, true);
      const show = stale ? summaryFromCache(stale) : null;
      if (stale && show) return { show, rooms: roomsFromRows(stale.groups, stale.lines, plan.rooms), sample: false };
      throw error;
    }
  }

  const detail = await fetchDetail(orderId, deps);
  const show = summaryFromCache(detail);
  if (!show) throw new UserFacingError("That order is not a confirmed gear order.", 404);
  return { show, rooms: roomsFromRows(detail.groups, detail.lines, plan.rooms), sample: false };
}

export function roomById(detail: ShowDetail, roomId: string): RoomView | null {
  return detail.rooms.find((room) => room.room.id === roomId) ?? null;
}
