import { civilWeekday, dateKey, diffDays, formatClock, formatDayLabel, zonedDateTime } from "../time";
import { productIdFrom } from "./rfid";

export const ORDER_STATUS = {
  quoting: 2406,
  confirmed: 2407,
  completed: 3136,
  cancelled: 2408,
} as const;

export type JobKind = "pull" | "return";
export type JobBucket = "today" | "tomorrow" | "week" | "later";
export type SheetProgress = "active" | "paused" | "complete";

export type WarehouseOrder = {
  id: string;
  name: string;
  /** Event title from the v1 events API. Empty until that lookup succeeds. */
  eventName: string;
  eventId: string;
  client: string;
  statusId: number;
  prepStart: string;
  leavesAt: string;
  returnAt: string;
};

export type JobCard = {
  orderId: string;
  name: string;
  /** Order name, shown when it is different from the event title. */
  subtitle: string;
  client: string;
  statusId: number;
  statusLabel: string;
  kind: JobKind;
  started: boolean;
  /** Pull-sheet progress. Null until someone opens the sheet. */
  progress: SheetProgress | null;
  bucket: JobBucket;
  whenIso: string;
  whenLabel: string;
  dateKey: string;
};

export type JobGroup = {
  id: JobBucket;
  label: string;
  jobs: JobCard[];
};

const STATUS_NAMES: Record<number, string> = {
  2406: "Quoting",
  2407: "Confirmed",
  3136: "Completed",
  2408: "Cancelled",
};

export function statusLabel(id: number): string {
  return STATUS_NAMES[id] ?? `Status ${id}`;
}

/** Quoting is the unconfirmed Lasso status. The job list says Unconfirmed so those cards stand apart from Confirmed. */
export function listStatusLabel(id: number): string {
  if (id === ORDER_STATUS.quoting) return "Unconfirmed";
  return statusLabel(id);
}

export function includeStatus(id: number, includeQuoting: boolean): boolean {
  if (id === ORDER_STATUS.confirmed) return true;
  if (id === ORDER_STATUS.quoting) return includeQuoting;
  return false;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function pickString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function nestedName(value: unknown): string {
  const record = asRecord(value);
  if (!record) return "";
  return pickString(record, ["name", "display_name", "company_name", "title"]);
}

export function readStatusId(record: Record<string, unknown>): number | null {
  const direct = record.status_id ?? record.order_status_id ?? record.statusId;
  if (typeof direct === "number" && Number.isFinite(direct)) return direct;
  if (typeof direct === "string" && /^\d+$/.test(direct.trim())) return Number(direct.trim());
  const status = record.status;
  if (typeof status === "number" && Number.isFinite(status)) return status;
  if (typeof status === "string") {
    if (/^\d+$/.test(status.trim())) return Number(status.trim());
    const named: Record<string, number> = {
      quoting: ORDER_STATUS.quoting,
      confirmed: ORDER_STATUS.confirmed,
      completed: ORDER_STATUS.completed,
      cancelled: ORDER_STATUS.cancelled,
      canceled: ORDER_STATUS.cancelled,
    };
    return named[status.trim().toLowerCase()] ?? null;
  }
  const nested = asRecord(status);
  if (nested) {
    const id = nested.id ?? nested.status_id;
    if (typeof id === "number") return id;
    if (typeof id === "string" && /^\d+$/.test(id)) return Number(id);
  }
  return null;
}

/** Dates live on schedule_dates. A non-empty value there wins; otherwise the same keys at the top level. */
function scheduleOrTop(record: Record<string, unknown>, keys: string[]): string {
  const schedule = asRecord(record.schedule_dates);
  if (schedule) {
    const fromSchedule = pickString(schedule, keys);
    if (fromSchedule) return fromSchedule;
  }
  return pickString(record, keys);
}

export function readEventId(record: Record<string, unknown>): string {
  const event = record.event ?? record.event_id;
  if (typeof event === "number" && Number.isFinite(event) && event > 0) return String(Math.trunc(event));
  if (typeof event === "string" && /^\d+$/.test(event.trim())) return event.trim();
  const nested = asRecord(event);
  if (nested) {
    const id = nested.id;
    if (typeof id === "number" && Number.isFinite(id) && id > 0) return String(Math.trunc(id));
    if (typeof id === "string" && /^\d+$/.test(id.trim())) return id.trim();
  }
  return "";
}

export function normalizeOrder(value: unknown): WarehouseOrder | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = pickString(record, ["id", "pk", "order_id"]);
  const statusId = readStatusId(record);
  if (!id || statusId === null) return null;
  let client = pickString(record, ["client_name", "customer_name", "account_name", "company_name"]);
  if (!client) {
    for (const key of ["client", "customer", "account", "company"]) {
      client = nestedName(record[key]);
      if (client) break;
    }
  }
  return {
    id,
    name: pickString(record, ["name", "order_name", "event_name", "title"]) || `Order ${id}`,
    eventName: "",
    eventId: readEventId(record),
    client: client || "Client not set",
    statusId,
    prepStart: scheduleOrTop(record, ["prep_start", "prep_end", "prep_start_at", "prep_starts_at", "preparation_start", "prep_date"]),
    leavesAt: scheduleOrTop(record, ["leaves", "load_in", "leave", "leave_date", "leaves_at", "ship_date", "departure"]),
    returnAt: scheduleOrTop(record, ["return", "pick_up", "load_out", "return_date", "returns", "returns_at", "return_at"]),
  };
}

export function hasClock(value: string): boolean {
  return /T\d{2}:\d{2}/.test(value) || /\d{1,2}:\d{2}/.test(value);
}

export function instantFrom(value: string): Date | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return zonedDateTime(value, 12, 0);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export function whenLabel(value: string, todayKey: string): string {
  const instant = instantFrom(value);
  if (!instant) return "Date not set";
  const key = dateKey(instant);
  const day = formatDayLabel(key, todayKey);
  if (!hasClock(value)) return `${day} · time not set`;
  return `${day} · ${formatClock(instant)}`;
}

function pullInstant(order: WarehouseOrder): string {
  return order.prepStart || order.leavesAt;
}

export function bucketFor(key: string, todayKey: string): JobBucket | "skip" {
  const delta = diffDays(key, todayKey);
  if (delta < 0) return "skip";
  if (delta === 0) return "today";
  if (delta === 1) return "tomorrow";
  const untilSunday = (7 - civilWeekday(todayKey)) % 7;
  if (delta <= untilSunday) return "week";
  return "later";
}

const BUCKETS: { id: JobBucket; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "week", label: "This week" },
  { id: "later", label: "Later" },
];

export function jobCards(orders: WarehouseOrder[], kind: JobKind, includeQuoting: boolean, todayKey: string): JobCard[] {
  const cards: JobCard[] = [];
  for (const order of orders) {
    if (!includeStatus(order.statusId, includeQuoting)) continue;
    const raw = kind === "return" ? order.returnAt : pullInstant(order);
    const instant = instantFrom(raw);
    if (!instant) continue;
    const key = dateKey(instant);
    const bucket = bucketFor(key, todayKey);
    if (bucket === "skip") continue;
    const labelBase = whenLabel(raw, todayKey);
    const prefix = kind === "return" ? "Return" : order.prepStart ? "Prep" : "Leaves";
    const title = order.eventName || order.name;
    cards.push({
      orderId: order.id,
      name: title,
      subtitle: order.eventName && order.eventName !== order.name ? order.name : "",
      client: order.client,
      statusId: order.statusId,
      statusLabel: statusLabel(order.statusId),
      kind,
      started: false,
      progress: null,
      bucket,
      whenIso: instant.toISOString(),
      whenLabel: `${prefix} · ${labelBase}`,
      dateKey: key,
    });
  }
  cards.sort((a, b) => a.whenIso.localeCompare(b.whenIso) || a.name.localeCompare(b.name));
  const soon = cards.filter((card) => card.bucket !== "later");
  const later = cards.filter((card) => card.bucket === "later").slice(0, 5);
  return [...soon, ...later];
}

/**
 * Orders that would appear on the job list. The later cap is included.
 * Event titles are not required, so this can run before name lookups.
 * When two later jobs share a time, the order name breaks the tie.
 */
export function visibleOrders(orders: WarehouseOrder[], kind: JobKind, includeQuoting: boolean, todayKey: string): WarehouseOrder[] {
  const byId = new Map(orders.map((order) => [order.id, order]));
  const selected: WarehouseOrder[] = [];
  const seen = new Set<string>();
  for (const card of jobCards(orders, kind, includeQuoting, todayKey)) {
    if (seen.has(card.orderId)) continue;
    const order = byId.get(card.orderId);
    if (!order) continue;
    seen.add(card.orderId);
    selected.push(order);
  }
  return selected;
}

export function groupJobs(cards: JobCard[]): JobGroup[] {
  return BUCKETS.map((bucket) => ({
    id: bucket.id,
    label: bucket.label,
    jobs: cards.filter((card) => card.bucket === bucket.id),
  })).filter((group) => group.jobs.length > 0);
}

export type LineItem = { product: string; quantity: string; productId: string; warehouse: string };
export type LineGroup = { id: string; name: string; lines: LineItem[] };

function warehouseFrom(record: Record<string, unknown>): string {
  const value = record.warehouse ?? record.warehouse_id;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(Math.trunc(value));
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return pickString(value as Record<string, unknown>, ["id", "pk"]);
  }
  return "";
}

export function groupLineItems(items: unknown[], groups: unknown[], products: unknown[]): LineGroup[] {
  const productNames = new Map<string, string>();
  for (const value of products) {
    const record = asRecord(value);
    if (!record) continue;
    const id = pickString(record, ["id", "pk"]);
    const name = pickString(record, ["name", "title", "display_name"]);
    if (id && name) productNames.set(id, name);
  }
  const groupNames = new Map<string, string>();
  for (const value of groups) {
    const record = asRecord(value);
    if (!record) continue;
    const id = pickString(record, ["id", "pk"]);
    const name = pickString(record, ["name", "title"]);
    if (id && name) groupNames.set(id, name);
  }
  const grouped = new Map<string, LineItem[]>();
  for (const value of items) {
    const record = asRecord(value);
    if (!record) continue;
    const groupId = pickString(record, ["order_group", "order_group_id", "group", "group_id"]) || "ungrouped";
    const nestedGroup = asRecord(record.order_group);
    const resolvedGroup = nestedGroup ? pickString(nestedGroup, ["id", "pk"]) || groupId : groupId;
    if (nestedGroup) {
      const name = pickString(nestedGroup, ["name", "title"]);
      if (name && !groupNames.has(resolvedGroup)) groupNames.set(resolvedGroup, name);
    }
    let product = pickString(record, ["product_name", "name", "description"]);
    const productValue = record.product;
    if (!product && asRecord(productValue)) product = pickString(asRecord(productValue)!, ["name", "title"]);
    if (!product && (typeof productValue === "number" || typeof productValue === "string")) {
      product = productNames.get(String(productValue)) || `Product ${productValue}`;
    }
    const quantity = pickString(record, ["quantity", "qty", "count"]) || "1";
    const list = grouped.get(resolvedGroup) ?? [];
    list.push({
      product: product || "Item",
      quantity,
      productId: productIdFrom(record),
      warehouse: warehouseFrom(record),
    });
    grouped.set(resolvedGroup, list);
  }
  const result: LineGroup[] = [];
  for (const [id, lines] of grouped) {
    result.push({ id, name: groupNames.get(id) || (id === "ungrouped" ? "Ungrouped" : `Group ${id}`), lines });
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return result;
}
