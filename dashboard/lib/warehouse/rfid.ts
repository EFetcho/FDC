import { lassoBase, patchDescription, serialField } from "./lasso";

/** Keys a GET serialized_items payload might use. The public API is not known to return Stencil. */
export const STENCIL_KEY_PATTERN = /stencil|nickname/i;

export type StencilSource = "api" | "seed" | "unknown";

export type StencilRead = {
  known: boolean;
  value: string;
  source: StencilSource;
  /** Set when a GET body actually contained a stencil-like field. */
  apiKey?: string;
};

export function findStencilField(record: unknown, depth = 0): { key: string; value: string } | null {
  if (!record || typeof record !== "object" || depth > 2) return null;
  const entries = Object.entries(record as Record<string, unknown>);
  for (const [key, value] of entries) {
    if (!STENCIL_KEY_PATTERN.test(key)) continue;
    if (typeof value === "string" || value == null) return { key, value: (value ?? "").trim() };
  }
  if (depth >= 1) return null;
  for (const [, value] of entries) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const nested = findStencilField(value, depth + 1);
    if (nested) return nested;
  }
  return null;
}

export function resolveStencil(
  records: unknown[],
  seedValue: string | undefined,
): StencilRead {
  for (const record of records) {
    const found = findStencilField(record);
    if (found) return { known: true, value: found.value, source: "api", apiKey: found.key };
  }
  if (seedValue !== undefined) return { known: true, value: seedValue.trim(), source: "seed" };
  return { known: false, value: "", source: "unknown" };
}

export type MfrPlan = {
  manufacturerSerialNumber: string;
  adjusted: "empty" | "kept" | "prepended";
};

/**
 * Mfr Serial Number is the old barcode when nothing is there.
 * Otherwise the barcode and one space are prepended, unless the text already is that barcode
 * or already starts with that barcode and a space.
 */
export function planManufacturerSerial(barcode: string, existing: string | null | undefined): MfrPlan {
  const code = barcode.trim();
  const current = (existing ?? "").trim();
  if (!current) return { manufacturerSerialNumber: code, adjusted: "empty" };
  if (current === code || current.startsWith(`${code} `)) {
    return { manufacturerSerialNumber: current, adjusted: "kept" };
  }
  return { manufacturerSerialNumber: `${code} ${current}`, adjusted: "prepended" };
}

export function manufacturerSerialFrom(record: unknown): string | null {
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  const row = record as Record<string, unknown>;
  if (!("manufacturer_serial_number" in row) || row.manufacturer_serial_number == null) return null;
  const text = String(row.manufacturer_serial_number).trim();
  return text || null;
}

/** The first record that actually has the key wins, including a null value. */
export function manufacturerSerialFromRecords(records: unknown[]): string | null {
  for (const record of records) {
    if (!record || typeof record !== "object" || Array.isArray(record)) continue;
    if (!("manufacturer_serial_number" in (record as Record<string, unknown>))) continue;
    return manufacturerSerialFrom(record);
  }
  return null;
}

export function isEpc(value: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(value.trim());
}

export function normalizeEpc(value: string): string {
  return value.trim().toUpperCase();
}

const BLOCKED_STATUSES = ["filled", "out", "returning"];

export function blockedStatus(status: string): string | null {
  const normalized = status.trim().toLowerCase();
  const hit = BLOCKED_STATUSES.find((word) => normalized === word || normalized.startsWith(`${word} `) || normalized.startsWith(`${word}-`));
  if (!hit) return null;
  if (hit === "filled") return "Filled";
  if (hit === "out") return "Out";
  return "Returning";
}

const ORDER_KEYS = ["order", "order_id", "current_order", "current_order_id", "active_order", "active_order_id"];

export function linkedOrderId(record: Record<string, unknown>): string | null {
  if (record.on_order === true || record.is_on_order === true || record.on_active_order === true) return "active";
  for (const key of ORDER_KEYS) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(value);
    if (typeof value === "string" && value.trim() && value.trim() !== "0") return value.trim();
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const id = (value as Record<string, unknown>).id;
      if (typeof id === "number" && id > 0) return String(id);
      if (typeof id === "string" && id.trim()) return id.trim();
    }
  }
  return null;
}

export function pickString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

export function productIdFrom(record: Record<string, unknown>): string {
  const product = record.product ?? record.product_id;
  if (typeof product === "number" && Number.isFinite(product) && product > 0) return String(Math.trunc(product));
  if (typeof product === "string" && /^\d+$/.test(product.trim())) return product.trim();
  if (product && typeof product === "object" && !Array.isArray(product)) {
    const id = (product as Record<string, unknown>).id;
    if (typeof id === "number" && Number.isFinite(id) && id > 0) return String(Math.trunc(id));
    if (typeof id === "string" && /^\d+$/.test(id.trim())) return id.trim();
  }
  return "";
}

function productRecord(record: Record<string, unknown>): Record<string, unknown> | null {
  const product = record.product;
  if (product && typeof product === "object" && !Array.isArray(product)) return product as Record<string, unknown>;
  return null;
}

function labeledName(record: Record<string, unknown>): string {
  return pickString(record, ["product_name", "asset_name", "product_title", "name", "title", "display_name"]);
}

function labeledDetail(record: Record<string, unknown>): string {
  const category = pickString(record, ["category_name", "category", "product_category", "type"]);
  const model = pickString(record, ["model", "model_name", "model_number"]);
  return [category, model].filter(Boolean).join(" · ");
}

export type ProductIdentity = {
  productId: string;
  name: string;
  detail: string;
  unresolved: boolean;
};

/**
 * A serialized item usually carries a product id. The name comes from that product
 * when the item itself has no product_name. Missing names stay usable.
 */
export function describeProduct(item: Record<string, unknown>, catalog: Record<string, unknown> | null): ProductIdentity {
  const nested = productRecord(item);
  const productId = productIdFrom(item) || (catalog ? productIdFrom(catalog) || pickString(catalog, ["id"]) : "");
  const embedded = pickString(item, ["product_name", "asset_name", "product_title"]) || (nested ? labeledName(nested) : "");
  const catalogName = catalog ? labeledName(catalog) : "";
  const name = catalogName || embedded;
  const detail = (catalog ? labeledDetail(catalog) : "") || (nested ? labeledDetail(nested) : "") || labeledDetail(item);
  if (!name) {
    return { productId, name: "Unknown item", detail: productId ? `Product ${productId}` : detail, unresolved: true };
  }
  return { productId, name, detail, unresolved: false };
}

export function serialFrom(record: Record<string, unknown>): string {
  return pickString(record, ["asset_serial_code", "serial_code", "serial", "barcode", "asset_serial"]);
}

export function statusFrom(record: Record<string, unknown>): string {
  const direct = pickString(record, ["status_name", "asset_status", "availability", "state"]);
  if (direct) return direct;
  const status = record.status;
  if (typeof status === "string" && status.trim()) return status.trim();
  if (status && typeof status === "object" && !Array.isArray(status)) {
    const name = pickString(status as Record<string, unknown>, ["name", "label", "status"]);
    if (name) return name;
  }
  return "Status not set";
}

export function assetIdFrom(record: Record<string, unknown>): string {
  return pickString(record, ["id", "pk"]);
}

export type AssetView = {
  id: string;
  productName: string;
  productDetail: string;
  productId: string;
  unresolved: boolean;
  serial: string;
  status: string;
  onOrderId: string | null;
};

export function assetView(record: Record<string, unknown>): AssetView | null {
  const id = assetIdFrom(record);
  if (!id) return null;
  const identity = describeProduct(record, null);
  return {
    id,
    productName: identity.name,
    productDetail: identity.detail,
    productId: identity.productId,
    unresolved: identity.unresolved,
    serial: serialFrom(record),
    status: statusFrom(record),
    onOrderId: linkedOrderId(record),
  };
}

export function withProduct(view: AssetView, identity: ProductIdentity): AssetView {
  return {
    ...view,
    productName: identity.name,
    productDetail: identity.detail,
    productId: identity.productId || view.productId,
    unresolved: identity.unresolved,
  };
}

export type LookupStop = {
  ok: false;
  tone: "error" | "duplicate";
  message: string;
};

export type LookupReady = {
  ok: true;
  asset: AssetView;
  manufacturerSerial: string | null;
  plan: MfrPlan;
};

export function assessAsset(asset: AssetView, manufacturerSerial: string | null, scanned: string): LookupStop | LookupReady {
  if (isEpc(asset.serial) || isEpc(scanned)) {
    return {
      ok: false,
      tone: "error",
      message: "This asset is already converted. The serial is already a 24-character RFID code.",
    };
  }
  const blocked = blockedStatus(asset.status);
  if (blocked) {
    return {
      ok: false,
      tone: "error",
      message: `This asset is ${blocked}. Lasso blocks edits while it is ${blocked}.`,
    };
  }
  if (asset.onOrderId) {
    return {
      ok: false,
      tone: "error",
      message: "This asset is on an active order. Lasso blocks edits until it is off that order.",
    };
  }
  const barcode = asset.serial || scanned.trim();
  const plan = planManufacturerSerial(barcode, manufacturerSerial);
  return { ok: true, asset: { ...asset, serial: barcode }, manufacturerSerial, plan };
}

export type SavedFields = {
  assetSerialCode: string;
  manufacturerSerialNumber: string | null;
};

export function savedFieldsFrom(record: Record<string, unknown>, serialKey = serialField()): SavedFields {
  const serial = String(record[serialKey] ?? record.asset_serial_code ?? record.serial ?? "").trim();
  return { assetSerialCode: serial, manufacturerSerialNumber: manufacturerSerialFrom(record) };
}

export function mismatchedFields(expected: { assetSerialCode: string; manufacturerSerialNumber?: string | null }, actual: SavedFields): string[] {
  const missed: string[] = [];
  if (actual.assetSerialCode.trim().toLowerCase() !== expected.assetSerialCode.trim().toLowerCase()) {
    missed.push("asset serial code");
  }
  if (expected.manufacturerSerialNumber !== undefined) {
    const wanted = expected.manufacturerSerialNumber?.trim() || null;
    const got = actual.manufacturerSerialNumber?.trim() || null;
    if (wanted !== got) missed.push("Mfr Serial Number");
  }
  return missed;
}

export function saveMismatchMessage(fields: string[]): string {
  return `Lasso accepted the update, but ${fields.join(" and ")} did not save.`;
}

export function convertedMessage(barcode: string): string {
  return `Converted. RFID tag saved. Old barcode ${barcode.trim()} saved to Mfr Serial Number.`;
}

export function conversionPayload(id: string, manufacturerSerial: string, epc: string) {
  return patchDescription(id, manufacturerSerial, normalizeEpc(epc));
}

/**
 * Restores the old asset serial and the previous Mfr Serial Number.
 * Null is sent when the previous value was empty. A legacy log row with no manufacturer field leaves that field alone.
 */
export function undoPayload(
  id: string,
  before: { assetSerialCode: string; manufacturerSerialNumber?: string | null },
) {
  if (!before.assetSerialCode.trim()) {
    throw new Error("Refusing to clear the asset serial.");
  }
  const body: Record<string, string | null> = { [serialField()]: before.assetSerialCode.trim() };
  if ("manufacturerSerialNumber" in before) {
    const prior = before.manufacturerSerialNumber;
    body.manufacturer_serial_number = prior === null || prior === undefined ? null : prior.trim() || null;
  }
  return {
    method: "PATCH" as const,
    url: `${lassoBase()}/serialized_items/${encodeURIComponent(id)}`,
    body,
  };
}

export function matchRecords(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) {
    return body.filter((row) => row && typeof row === "object") as Record<string, unknown>[];
  }
  if (!body || typeof body !== "object") return [];
  const record = body as Record<string, unknown>;
  for (const key of ["results", "data", "items"]) {
    if (Array.isArray(record[key])) {
      return (record[key] as unknown[]).filter((row) => row && typeof row === "object") as Record<string, unknown>[];
    }
  }
  if ("id" in record || "asset_serial_code" in record) return [record];
  return [];
}
