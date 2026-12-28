import { UserFacingError } from "../errors";
import { dateKey } from "../time";
import { lassoV1Base, readEventInfo } from "../warehouse/events";
import { lassoBase, lassoConfigured, lassoList, lassoRequest } from "../warehouse/lasso";
import { ORDER_STATUS, readStatusId, statusLabel } from "../warehouse/orders";
import { applyEdits, calculatePackage, suggestAnswers } from "./calculate";
import { readShowPlan } from "./plan-store";
import { groupRooms } from "./rooms";
import { SAMPLE_ORDER_ID, sampleGeneralSessionGroups, sampleGroups, sampleShows } from "./sample";
import type { CablePackage, GearLine, ParsedRoom, RawGroup, RoomAnswers, ShowSummary } from "./types";

type ListFn = (path: string, query?: Record<string, string>) => Promise<unknown[]>;
type GetFn = (url: string) => Promise<{ status: number; body: unknown } | null>;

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

function stillUpcoming(show: ShowSummary, today: string): boolean {
  const end = show.returnAt || show.dateEnd || show.leavesAt;
  if (!end) return true;
  const key = end.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return true;
  return key >= today;
}

export async function listConfirmedShows(deps?: { list?: ListFn; get?: GetFn; now?: () => Date }): Promise<{ shows: ShowSummary[]; sample: boolean }> {
  if (!deps?.list && !lassoConfigured()) return { shows: sampleShows(), sample: true };
  const list = deps?.list ?? ((path, query) => lassoList(path, query));
  const get = deps?.get ?? ((url) => lassoRequest(url, { method: "GET" }));
  const today = dateKey(deps?.now?.() ?? new Date());
  const rows = await list("/orders");
  const shows = rows
    .map(summarizeOrder)
    .filter((show): show is ShowSummary => Boolean(show))
    .filter((show) => stillUpcoming(show, today))
    .slice(0, 60);
  for (const show of shows) {
    if (!show.eventId) continue;
    const event = await eventDates(show.eventId, get);
    if (event.name) show.eventName = event.name;
    if (event.client) show.client = event.client;
    if (event.begin) show.dateBegin = event.begin;
    if (event.end) show.dateEnd = event.end;
    if (event.venue) show.venue = event.venue;
  }
  shows.sort((a, b) => (a.dateBegin || a.leavesAt).localeCompare(b.dateBegin || b.leavesAt) || a.eventName.localeCompare(b.eventName));
  return { shows, sample: false };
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

async function eventDates(eventId: string, get: GetFn): Promise<{ name: string; begin: string; end: string; client: string; venue: string }> {
  if (!eventId) return { name: "", begin: "", end: "", client: "", venue: "" };
  const page = await get(`${lassoV1Base()}/events/${encodeURIComponent(eventId)}`);
  if (!page || page.status < 200 || page.status >= 300) return { name: "", begin: "", end: "", client: "", venue: "" };
  const info = readEventInfo(page.body);
  const record = asRecord(page.body);
  const data = record && asRecord(record.data) ? asRecord(record.data) : record;
  return {
    name: info?.name ?? "",
    client: info?.clientName ?? "",
    begin: data ? text(data.date_begin) : "",
    end: data ? text(data.date_end) : "",
    venue: venueFrom(data),
  };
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

export async function loadShowDetail(
  orderId: string,
  deps?: { list?: ListFn; get?: GetFn },
): Promise<ShowDetail> {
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
  const list = deps?.list ?? ((path, query) => lassoList(path, query));
  const get = deps?.get ?? ((url) => lassoRequest(url, { method: "GET" }));
  const order = await readOrder(orderId, get);
  const summary = summarizeOrder(order);
  if (!summary) throw new UserFacingError("That order is not a confirmed gear order.", 404);
  const event = await eventDates(summary.eventId, get);
  summary.eventName = event.name || summary.eventName;
  summary.client = event.client || summary.client;
  summary.dateBegin = event.begin;
  summary.dateEnd = event.end;
  summary.venue = event.venue || summary.venue;

  const groupRows = await list("/order_groups", { order: orderId });
  const lineRows = await list("/order_line_items", { order: orderId });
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
  return { show: summary, rooms: buildRooms([...grouped.values()], plan.rooms), sample: false };
}

export function roomById(detail: ShowDetail, roomId: string): RoomView | null {
  return detail.rooms.find((room) => room.room.id === roomId) ?? null;
}
