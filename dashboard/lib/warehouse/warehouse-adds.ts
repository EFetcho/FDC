import { friendlyError } from "../errors";
import { invalidateOrderLines } from "./line-cache";
import { lassoBase, lassoList, lassoRequest, lassoWritesEnabled } from "./lasso";
import { NOT_SENT_TO_LASSO } from "./pull-sheet";

export const WAREHOUSE_ADDS_GROUP = "Warehouse Adds";

/**
 * Lucy saw warehouse 947 on current order lines. Used only when the order's
 * own lines do not include a warehouse id. Not a documented constant.
 */
export const OBSERVED_WAREHOUSE_ID = "947";

/**
 * Confirmed by a live test write on a throwaway order:
 * - POST /order_groups { order, name: "Warehouse Adds" } returns { id, name, order, ... }.
 * - POST /order_line_items requires charge_quantity. The body that worked is
 *   { order, order_group, product, quantity: 1, charge_quantity: 1, warehouse,
 *   discount_percent: 100, internal_only: true }. The response is an array.
 *   rate fills from the product's day rate. Discount fields in that POST body
 *   are unreliable, so this function reads the line back before treating it as sent.
 * - internal_only: true hides the line from the client quote.
 * - GET /order_line_items/{id} is the read-back. DELETE on a line or group returns 204.
 *   This app does not delete them.
 *
 * Pricing is WAREHOUSE_ADD_PRICING. "discount-100" is the tested default.
 * "rate-0" sends rate 0 instead of discount_percent 100.
 * This function does not call Lasso unless LASSO_WRITES_ENABLED and
 * LASSO_WAREHOUSE_ADDS_ENABLED are both on.
 */

/** One switch for how a warehouse add is priced. Keep discount-100 unless that decision changes. */
export type LinePricing = "discount-100" | "rate-0";
export const WAREHOUSE_ADD_PRICING: LinePricing = "discount-100";
export const WAREHOUSE_ADD_QUANTITY = 1;

export type AddSendResult = {
  sent: boolean;
  failed: boolean;
  message: string;
  lineId?: string;
};

type JsonBody = Record<string, string | number | boolean>;

function flagOn(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

export function warehouseAddsEnabled(): boolean {
  return flagOn(process.env.LASSO_WAREHOUSE_ADDS_ENABLED) && lassoWritesEnabled();
}

function idValue(value: string): string | number {
  return /^\d+$/.test(value) ? Number(value) : value;
}

export function warehouseForAdd(warehouses: string[]): string {
  const found = warehouses.map((value) => value.trim()).find(Boolean);
  return found || OBSERVED_WAREHOUSE_ID;
}

export function orderGroupBody(orderId: string): JsonBody {
  return { order: idValue(orderId), name: WAREHOUSE_ADDS_GROUP };
}

export function linePricingFields(pricing: LinePricing = WAREHOUSE_ADD_PRICING): JsonBody {
  if (pricing === "rate-0") return { rate: 0 };
  return { discount_percent: 100 };
}

export function orderLineBody(
  input: {
    orderId: string;
    groupId: string;
    productId: string;
    warehouseId: string;
    quantity?: number;
  },
  pricing: LinePricing = WAREHOUSE_ADD_PRICING,
): JsonBody {
  const quantity = input.quantity ?? WAREHOUSE_ADD_QUANTITY;
  return {
    order: idValue(input.orderId),
    order_group: idValue(input.groupId),
    product: idValue(input.productId),
    quantity,
    charge_quantity: quantity,
    warehouse: idValue(input.warehouseId),
    internal_only: true,
    ...linePricingFields(pricing),
  };
}

function recordFrom(body: unknown): Record<string, unknown> | null {
  if (Array.isArray(body)) return recordFrom(body[0]);
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (Array.isArray(record.results) && record.results.length > 0) return recordFrom(record.results[0]);
  return record;
}

function looseId(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const nested = value as Record<string, unknown>;
    return looseId(nested.id ?? nested.pk);
  }
  return "";
}

function looseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function looseBool(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true" || value === "True") return true;
  if (value === 0 || value === "0" || value === "false" || value === "False") return false;
  return null;
}

/** The POST response's discount fields are not trustworthy. This checks the GET read-back. */
export function lineReadBackMatches(
  body: unknown,
  expected: {
    lineId: string;
    orderId: string;
    groupId: string;
    productId: string;
    warehouseId: string;
    quantity: number;
    pricing?: LinePricing;
  },
): boolean {
  const record = recordFrom(body);
  if (!record) return false;
  const pricing = expected.pricing ?? WAREHOUSE_ADD_PRICING;
  if (looseId(record.id ?? record.pk) !== expected.lineId) return false;
  if (looseId(record.order ?? record.order_id) !== expected.orderId) return false;
  if (looseId(record.order_group ?? record.order_group_id) !== expected.groupId) return false;
  if (looseId(record.product ?? record.product_id) !== expected.productId) return false;
  if (looseId(record.warehouse ?? record.warehouse_id) !== expected.warehouseId) return false;
  if (looseNumber(record.quantity) !== expected.quantity) return false;
  if (looseNumber(record.charge_quantity) !== expected.quantity) return false;
  if (looseBool(record.internal_only) !== true) return false;
  if (pricing === "rate-0") return looseNumber(record.rate) === 0;
  return looseNumber(record.discount_percent) === 100;
}

export function createdId(body: unknown): string {
  if (Array.isArray(body)) return createdId(body[0]);
  if (!body || typeof body !== "object") return "";
  const record = body as Record<string, unknown>;
  const id = record.id ?? record.pk;
  if (typeof id === "number" && Number.isFinite(id)) return String(Math.trunc(id));
  if (typeof id === "string" && id.trim()) return id.trim();
  if (Array.isArray(record.results) && record.results.length > 0) return createdId(record.results[0]);
  return "";
}

export function groupName(row: unknown): { id: string; name: string } | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const record = row as Record<string, unknown>;
  const id = createdId(record);
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!id || !name) return null;
  return { id, name };
}

type Post = (path: string, body: JsonBody) => Promise<{ status: number; body: unknown }>;
type GetLine = (path: string) => Promise<{ status: number; body: unknown }>;

async function defaultPost(path: string, body: JsonBody): Promise<{ status: number; body: unknown }> {
  const page = await lassoRequest(`${lassoBase()}${path}`, { method: "POST", body });
  return { status: page.status, body: page.body };
}

async function defaultGet(path: string): Promise<{ status: number; body: unknown }> {
  const page = await lassoRequest(`${lassoBase()}${path}`, { method: "GET" });
  return { status: page.status, body: page.body };
}

export async function sendWarehouseAdd(
  input: { orderId: string; productId: string; warehouseId: string },
  deps?: { listGroups?: () => Promise<unknown[]>; post?: Post; get?: GetLine },
): Promise<AddSendResult> {
  if (!warehouseAddsEnabled()) return { sent: false, failed: false, message: NOT_SENT_TO_LASSO };
  const productId = input.productId.trim();
  if (!productId) {
    return { sent: false, failed: true, message: "This item has no Lasso product id, so it was not sent." };
  }
  const listGroups = deps?.listGroups ?? (() => lassoList("/order_groups", { order: input.orderId }));
  const send = deps?.post ?? defaultPost;
  let wrote = false;
  const post: Post = async (path, body) => {
    const page = await send(path, body);
    if (page.status >= 200 && page.status < 300) wrote = true;
    return page;
  };
  const get = deps?.get ?? defaultGet;
  const pricing = WAREHOUSE_ADD_PRICING;
  try {
    const listed = (await listGroups()).map(groupName).filter((group): group is { id: string; name: string } => Boolean(group));
    let group = listed.find((item) => item.name === WAREHOUSE_ADDS_GROUP);
    if (!group) {
      const created = await post("/order_groups", orderGroupBody(input.orderId));
      if (created.status < 200 || created.status >= 300) {
        return { sent: false, failed: true, message: "Lasso did not create the Warehouse Adds group." };
      }
      let id = createdId(created.body);
      if (!id) {
        const again = (await listGroups()).map(groupName).filter((item): item is { id: string; name: string } => Boolean(item));
        id = again.find((item) => item.name === WAREHOUSE_ADDS_GROUP)?.id ?? "";
      }
      if (!id) return { sent: false, failed: true, message: "Lasso did not return the Warehouse Adds group." };
      group = { id, name: WAREHOUSE_ADDS_GROUP };
    }
    const warehouseId = input.warehouseId.trim() || OBSERVED_WAREHOUSE_ID;
    const line = await post("/order_line_items", orderLineBody({
      orderId: input.orderId,
      groupId: group.id,
      productId,
      warehouseId,
      quantity: WAREHOUSE_ADD_QUANTITY,
    }, pricing));
    if (line.status < 200 || line.status >= 300) {
      return { sent: false, failed: true, message: "Lasso did not add that line." };
    }
    const lineId = createdId(line.body);
    if (!lineId) return { sent: false, failed: true, message: "Lasso did not return the new line." };
    const read = await get(`/order_line_items/${encodeURIComponent(lineId)}`);
    if (read.status < 200 || read.status >= 300) {
      return { sent: false, failed: true, lineId, message: "Lasso added the line, but reading it back failed." };
    }
    const confirmed = lineReadBackMatches(read.body, {
      lineId,
      orderId: input.orderId,
      groupId: group.id,
      productId,
      warehouseId,
      quantity: WAREHOUSE_ADD_QUANTITY,
      pricing,
    });
    if (!confirmed) {
      return { sent: false, failed: true, lineId, message: "Lasso added the line, but the read-back did not confirm it." };
    }
    return {
      sent: true,
      failed: false,
      message: "Added to Lasso in Warehouse Adds.",
      lineId,
    };
  } catch (error) {
    return { sent: false, failed: true, message: friendlyError(error, "Lasso did not add that line.") };
  } finally {
    if (wrote) await invalidateOrderLines(input.orderId).catch(() => undefined);
  }
}
