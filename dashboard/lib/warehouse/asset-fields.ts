import { UserFacingError } from "../errors";
import { zonedDateTime, zonedParts } from "../time";

/**
 * Pure asset-add rules. This file does not read secrets or call Lasso,
 * so client components can import it.
 *
 * Lasso allows serialized and unserialized units on the same product.
 * Untracked stock is a count, not a warning.
 *
 * One-at-a-time adds require an asset tag. Rapid-fire (no asset tag) sends
 * manufacturer_serial_number as "" only when noAssetTag is set. A blank tag
 * without that flag is still rejected. A non-empty tag is validated either way.
 */

/** Indianapolis. The legacy zone name matches the clock used on the floor. */
export const ASSET_TIME_ZONE = "America/Indianapolis";

/** Ordinary sellable products. Kits, packages, and containers are other types. */
export const PRODUCT_TYPE_ITEM = 1;

/** `/products` ignores filters. Page with this limit and follow `next`. */
export const PRODUCT_PAGE_LIMIT = 500;

export const ASSET_WAREHOUSE_ID = 947;
export const ASSET_STATUS = 1;

export const ASSETS_PATH = "/warehouse/assets";
export const LEGACY_RFID_PATH = "/warehouse/rfid";

export type AssetProduct = {
  id: string;
  name: string;
};

export type AssetCreateInput = {
  productId: string;
  epc: string;
  assetTag: string;
  purchaseDate: string;
  purchasePrice: string;
  /** Blank asset tag is intentional. Sent as manufacturer_serial_number: "". */
  noAssetTag?: boolean;
};

export type SerializedItemBody = {
  product: number;
  asset_serial_code: string;
  manufacturer_serial_number: string;
  warehouse: number;
  status: number;
  purchase_date: string;
  purchase_price: number | null;
  replacement_price: number | null;
  disposal_date: null;
  disposal_price: null;
  notes: string;
  po_number: null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function integerValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  if (isRecord(value)) return integerValue(value.id ?? value.pk);
  return null;
}

export function productType(record: Record<string, unknown>): number | null {
  return integerValue(record.product_type ?? record.productType);
}

function textValue(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  }
  return "";
}

export function toAssetProduct(row: unknown): AssetProduct | null {
  if (!isRecord(row) || productType(row) !== PRODUCT_TYPE_ITEM) return null;
  const id = textValue(row, ["id", "pk"]);
  const name = textValue(row, ["name", "product_name", "title"]);
  if (!/^\d+$/.test(id) || !name) return null;
  return { id, name };
}

/** Name match for a catalog that was already loaded. Empty query matches nothing. */
export function filterProductsByName(products: readonly AssetProduct[], query: string, limit = 25): AssetProduct[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const starts: AssetProduct[] = [];
  const contains: AssetProduct[] = [];
  for (const product of products) {
    const name = product.name.toLowerCase();
    if (name.startsWith(needle)) starts.push(product);
    else if (name.includes(needle)) contains.push(product);
  }
  return [...starts, ...contains].slice(0, limit);
}

export function normalizeAssetEpc(value: string): string {
  return value.trim().toUpperCase();
}

/** RFID EPCs used here are 24 uppercase hex characters. */
export function isAssetEpc(value: string): boolean {
  return /^[0-9A-F]{24}$/.test(normalizeAssetEpc(value));
}

export function assetTagError(value: string, options?: { allowBlank?: boolean }): string | null {
  const tag = value.trim();
  if (!tag) return options?.allowBlank ? null : "Asset tag # is required.";
  if (tag.length > 80 || /[\u0000-\u001f]/.test(tag)) return "Asset tag # is too long or has a line break.";
  return null;
}

/** JSON body from the add-asset screen. noAssetTag is only the boolean true. */
export function assetCreateInput(body: Record<string, unknown>): AssetCreateInput {
  return {
    productId: typeof body.productId === "string" ? body.productId : "",
    epc: typeof body.epc === "string" ? body.epc : "",
    assetTag: typeof body.assetTag === "string" ? body.assetTag : "",
    purchaseDate: typeof body.purchaseDate === "string" ? body.purchaseDate : "",
    purchasePrice: typeof body.purchasePrice === "string" ? body.purchasePrice : "",
    noAssetTag: body.noAssetTag === true,
  };
}

/** Blank is null. A present price is a non-negative number with at most two decimal places. */
export function parsePurchasePrice(raw: string): number | null {
  const text = raw.trim().replace(/[$,]/g, "");
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new UserFacingError("Purchase price should be a number like 1250 or 1250.00.");
  }
  return Number(text);
}

/**
 * Local midnight on the Indianapolis clock, as UTC.
 * 2026-12-14 is 2026-12-14T05:00:00.000Z (EST). July is four hours ahead of UTC.
 */
export function purchaseDateUtc(ymd: string, timeZone = ASSET_TIME_ZONE): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new UserFacingError("Enter a purchase date.");
  const date = zonedDateTime(ymd, 0, 0, timeZone);
  const parts = zonedParts(date, timeZone);
  const key = `${parts.year}-${parts.month}-${parts.day}`;
  if (key !== ymd || parts.hour !== "00" || parts.minute !== "00" || parts.second !== "00") {
    throw new UserFacingError("Enter a purchase date.");
  }
  return date.toISOString();
}

export function serializedItemBody(input: AssetCreateInput): SerializedItemBody {
  const productId = input.productId.trim();
  if (!/^\d+$/.test(productId)) throw new UserFacingError("Pick an item.");
  const epc = normalizeAssetEpc(input.epc);
  if (!isAssetEpc(epc)) throw new UserFacingError("RFID tags are 24 hex characters.");
  const noTag = input.noAssetTag === true;
  const tagError = assetTagError(input.assetTag, { allowBlank: noTag });
  if (tagError) throw new UserFacingError(tagError);
  const price = parsePurchasePrice(input.purchasePrice);
  return {
    product: Number(productId),
    asset_serial_code: epc,
    manufacturer_serial_number: input.assetTag.trim(),
    warehouse: ASSET_WAREHOUSE_ID,
    status: ASSET_STATUS,
    purchase_date: purchaseDateUtc(input.purchaseDate),
    purchase_price: price,
    replacement_price: price,
    disposal_date: null,
    disposal_price: null,
    notes: "",
    po_number: null,
  };
}

export function duplicateAssetTag(serials: readonly string[], tag: string): boolean {
  const needle = tag.trim().toLowerCase();
  if (!needle) return false;
  return serials.some((item) => item.trim().toLowerCase() === needle);
}

export function duplicateTagWarning(tag: string): string {
  return `Another unit of this item already uses asset tag ${tag.trim()}. Lasso does not block that duplicate.`;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

const QUANTITY_KEYS = ["quantity", "qty", "on_hand", "stock", "available"];

/** Sum on-hand quantities. A row with no quantity counts as one unit. Zero and negative quantities add nothing. */
export function unserializedUnitCount(rows: readonly unknown[]): number {
  let total = 0;
  for (const row of rows) {
    if (!isRecord(row)) continue;
    let qty: number | null = null;
    for (const key of QUANTITY_KEYS) {
      if (key in row) {
        qty = finiteNumber(row[key]);
        break;
      }
    }
    if (qty === null) {
      total += 1;
      continue;
    }
    if (qty > 0) total += qty;
  }
  return total;
}

export function formatUnitCount(units: number): string {
  if (!Number.isFinite(units)) return "0";
  const shown = Number.isInteger(units) ? units : Math.round(units * 100) / 100;
  return shown.toLocaleString("en-US");
}

/** Neutral line. Null when there is nothing untracked to mention. */
export function untrackedLine(units: number): string | null {
  if (!Number.isFinite(units) || units <= 0) return null;
  return `Also has ${formatUnitCount(units)} untracked ${units === 1 ? "unit" : "units"}`;
}

function listRows(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body.filter(isRecord);
  if (!isRecord(body)) return [];
  for (const key of ["results", "data", "items"]) {
    if (Array.isArray(body[key])) return body[key].filter(isRecord);
  }
  if ("id" in body || "asset_serial_code" in body) return [body];
  return [];
}

function listCount(body: unknown): number | null {
  if (!isRecord(body)) return null;
  const count = body.count;
  return typeof count === "number" && Number.isFinite(count) ? count : null;
}

function serialText(record: Record<string, unknown>): string {
  return textValue(record, ["asset_serial_code", "serial_code", "serial", "barcode", "asset_serial"]);
}

function idText(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(Math.trunc(value));
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return value.trim();
  if (isRecord(value)) return idText(value.id ?? value.pk);
  return "";
}

function productText(record: Record<string, unknown>): string {
  return idText(record.product ?? record.product_id);
}

/**
 * How many serialized items already use this EPC.
 * A positive `count` with an empty list is a conflict. Rows for other serials mean the filter was ignored.
 */
export function epcConflictCount(body: unknown, epc: string): number {
  const wanted = normalizeAssetEpc(epc);
  const rows = listRows(body);
  const matched = rows.filter((row) => {
    const serial = serialText(row);
    return Boolean(serial) && normalizeAssetEpc(serial) === wanted;
  });
  if (matched.length > 0) return matched.length;
  const count = listCount(body);
  if (rows.length === 0) return count ?? 0;
  if (rows.every((row) => !serialText(row))) return count ?? rows.length;
  return 0;
}

export function rowsForProduct(rows: readonly unknown[], productId: string): Record<string, unknown>[] {
  const records = rows.filter(isRecord);
  const tagged = records.filter((row) => productText(row));
  if (tagged.length === 0) return records;
  return records.filter((row) => productText(row) === productId);
}

export function manufacturerSerials(rows: readonly Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  const serials: string[] = [];
  for (const row of rows) {
    const value = row.manufacturer_serial_number;
    if (typeof value !== "string" && typeof value !== "number") continue;
    const text = String(value).trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    serials.push(text);
  }
  return serials;
}

export function readBackConfirms(body: unknown, expected: SerializedItemBody, id: string): boolean {
  if (!isRecord(body)) return false;
  if (textValue(body, ["id", "pk"]) !== id) return false;
  const serial = serialText(body);
  if (!serial || normalizeAssetEpc(serial) !== expected.asset_serial_code) return false;
  if (!manufacturerSerialMatches(body.manufacturer_serial_number, expected.manufacturer_serial_number)) return false;
  if (productText(body) !== String(expected.product)) return false;
  return true;
}

/** A blank tag matches "" or a null from Lasso. Any other tag must match exactly. */
function manufacturerSerialMatches(actual: unknown, expected: string): boolean {
  if (typeof actual === "string") return actual.trim() === expected;
  return expected === "" && (actual === null || actual === undefined);
}
