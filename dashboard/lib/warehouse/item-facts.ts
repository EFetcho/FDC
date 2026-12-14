import { isEpc, manufacturerSerialFrom, normalizeEpc, pickString } from "./rfid";

export type ItemOrder = {
  when: "current" | "next";
  label: string;
};

export type ItemFacts = {
  assetTag: string;
  warehouse: string;
  orders: ItemOrder[];
};

const CURRENT_KEYS = ["order", "order_id", "current_order", "current_order_id", "active_order", "active_order_id"];
const NEXT_KEYS = ["next_order", "next_order_id", "upcoming_order", "upcoming_order_id"];

function orderLabel(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return `Order ${Math.trunc(value)}`;
  if (typeof value === "string") {
    const text = value.trim();
    if (text && text !== "0") return `Order ${text}`;
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const name = pickString(row, ["name", "order_name", "title", "event_name"]);
  const id = pickString(row, ["id"]);
  if (name && id && id !== "0") return `${name} (${id})`;
  if (name) return name;
  if (id && id !== "0") return `Order ${id}`;
  return null;
}

function orderFromKeys(record: Record<string, unknown>, keys: string[], when: ItemOrder["when"]): ItemOrder | null {
  for (const key of keys) {
    if (!(key in record)) continue;
    const label = orderLabel(record[key]);
    if (label) return { when, label };
  }
  return null;
}

export function warehouseLabel(record: Record<string, unknown>): string {
  const named = pickString(record, ["warehouse_name"]);
  if (named) return named;
  const value = record.warehouse ?? record.warehouse_id;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(Math.trunc(value));
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const row = value as Record<string, unknown>;
    const name = pickString(row, ["name", "label", "title"]);
    if (name) return name;
    const id = pickString(row, ["id"]);
    if (id && id !== "0") return id;
  }
  return "";
}

/**
 * Fields a serialized item record actually carries.
 * Missing order keys stay empty. This does not look up an order.
 */
export function itemFacts(record: Record<string, unknown>): ItemFacts {
  const orders: ItemOrder[] = [];
  const current = orderFromKeys(record, CURRENT_KEYS, "current");
  if (current) orders.push(current);
  else if (record.on_order === true || record.is_on_order === true || record.on_active_order === true) {
    orders.push({ when: "current", label: "On an order" });
  }
  const next = orderFromKeys(record, NEXT_KEYS, "next");
  if (next) orders.push(next);
  return {
    assetTag: manufacturerSerialFrom(record) ?? "",
    warehouse: warehouseLabel(record),
    orders,
  };
}

export function preferFacts(primary: ItemFacts, fallback: ItemFacts): ItemFacts {
  return {
    assetTag: primary.assetTag || fallback.assetTag,
    warehouse: primary.warehouse || fallback.warehouse,
    orders: primary.orders.length > 0 ? primary.orders : fallback.orders,
  };
}

/**
 * The code the wand will type. An RFID serial wins over the text that was scanned,
 * so an asset-tag lookup still listens for the tag's EPC.
 */
export function listenCodeFor(serial: string, scanned: string): string {
  if (isEpc(serial)) return normalizeEpc(serial);
  if (isEpc(scanned)) return normalizeEpc(scanned);
  return serial.trim() || scanned.trim();
}

/**
 * Keep rows whose manufacturer serial matches exactly.
 * A full page that is not all matches means the filter was ignored, so none are used.
 */
export function matchingAssetTags(rows: unknown[], code: string, pageSize = 100): Record<string, unknown>[] {
  const needle = code.trim().toLowerCase();
  if (!needle) return [];
  const records = rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row));
  const exact = records.filter((row) => (manufacturerSerialFrom(row) ?? "").toLowerCase() === needle);
  if (exact.length === 0) return [];
  if (records.length >= pageSize && exact.length !== records.length) return [];
  return exact;
}
