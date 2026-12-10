import { friendlyError } from "../errors";
import { lassoBase, lassoList, lassoRequest, lassoWritesEnabled } from "./lasso";
import { NOT_SENT_TO_LASSO } from "./pull-sheet";

export const WAREHOUSE_ADDS_GROUP = "Warehouse Adds";

/**
 * Lucy saw warehouse 947 on current order lines. Used only when the order's
 * own lines do not include a warehouse id. Not a documented constant.
 */
export const OBSERVED_WAREHOUSE_ID = "947";

/**
 * Warehouse Adds writes are unconfirmed.
 *
 * Confirmed by a read of the live NX API (no write was sent):
 * - GET /order_groups?order= returns id, name, order, db_date_created, db_date_updated.
 *   OPTIONS Allow includes POST.
 * - GET /order_line_items?order= returns discount_percent, discount_amount, hide_price,
 *   internal_only, quote_only, warehouse, product, quantity, and the other totals.
 *   OPTIONS Allow includes POST.
 *
 * Not confirmed, because no write has been tested:
 * - POST /order_groups { order, name: "Warehouse Adds" }
 * - POST /order_line_items { order, order_group, product, quantity: 1, warehouse,
 *   discount_percent: 100, internal_only: true }
 *
 * internal_only is the best guess for hidden-from-quote. hide_price only hides the price.
 * There is no group-level hide or discount.
 * This function does not call Lasso unless LASSO_WRITES_ENABLED and
 * LASSO_WAREHOUSE_ADDS_ENABLED are both on.
 */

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

export function orderLineBody(input: {
  orderId: string;
  groupId: string;
  productId: string;
  warehouseId: string;
}): JsonBody {
  return {
    order: idValue(input.orderId),
    order_group: idValue(input.groupId),
    product: idValue(input.productId),
    quantity: 1,
    warehouse: idValue(input.warehouseId),
    discount_percent: 100,
    internal_only: true,
  };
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

async function defaultPost(path: string, body: JsonBody): Promise<{ status: number; body: unknown }> {
  const page = await lassoRequest(`${lassoBase()}${path}`, { method: "POST", body });
  return { status: page.status, body: page.body };
}

export async function sendWarehouseAdd(
  input: { orderId: string; productId: string; warehouseId: string },
  deps?: { listGroups?: () => Promise<unknown[]>; post?: Post },
): Promise<AddSendResult> {
  if (!warehouseAddsEnabled()) return { sent: false, failed: false, message: NOT_SENT_TO_LASSO };
  const productId = input.productId.trim();
  if (!productId) {
    return { sent: false, failed: true, message: "This item has no Lasso product id, so it was not sent." };
  }
  const listGroups = deps?.listGroups ?? (() => lassoList("/order_groups", { order: input.orderId }));
  const post = deps?.post ?? defaultPost;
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
    const line = await post("/order_line_items", orderLineBody({
      orderId: input.orderId,
      groupId: group.id,
      productId,
      warehouseId: input.warehouseId.trim() || OBSERVED_WAREHOUSE_ID,
    }));
    if (line.status < 200 || line.status >= 300) {
      return { sent: false, failed: true, message: "Lasso did not add that line." };
    }
    const lineId = createdId(line.body);
    return {
      sent: true,
      failed: false,
      message: "Added to Lasso in Warehouse Adds.",
      lineId: lineId || undefined,
    };
  } catch (error) {
    return { sent: false, failed: true, message: friendlyError(error, "Lasso did not add that line.") };
  }
}
