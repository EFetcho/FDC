import { UserFacingError } from "../errors";
import { lassoAuthorization, lassoBase, lassoRequest } from "../warehouse/lasso";
import { pushableLines } from "./calculate";
import type { CablePackage } from "./types";

export const CABLE_WAREHOUSE_ID = 947;

export type LassoCall = {
  method: "GET" | "POST" | "PATCH";
  path: string;
  body?: Record<string, string | number | boolean | null>;
};

export type DryRunLine = {
  productId: number;
  name: string;
  quantity: number;
  post: Record<string, string | number | boolean | null>;
  patch: Record<string, string | number | boolean | null>;
};

export type DryRunPreview = {
  orderId: string;
  groupName: string;
  locked: boolean;
  writesEnabled: boolean;
  orderTotal: number | null;
  lines: DryRunLine[];
  refused: string | null;
};

/** Live cable writes stay off unless this exact flag is the string true. */
export function cablePackageWritesEnabled(): boolean {
  return process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE === "true";
}

export function cableGroupName(roomName: string): string {
  return `Cable Package — ${roomName}`.slice(0, 120);
}

export function linePostBody(input: {
  orderId: string;
  groupId: string;
  productId: number;
  quantity: number;
}): Record<string, string | number | boolean | null> {
  return {
    order: /^\d+$/.test(input.orderId) ? Number(input.orderId) : input.orderId,
    order_group: /^\d+$/.test(input.groupId) ? Number(input.groupId) : input.groupId,
    product: input.productId,
    warehouse: CABLE_WAREHOUSE_ID,
    quantity: input.quantity,
    charge_quantity: 0,
    rate: 0,
    discount_percent: 0,
    internal_only: true,
    quote_only: false,
    multiplier: 1,
  };
}

/** Lasso puts the catalog rate back on POST, so the follow-up PATCH forces $0 internal. */
export function linePatchBody(): Record<string, string | number | boolean | null> {
  return {
    rate: 0,
    charge_quantity: 0,
    internal_only: true,
    quote_only: false,
  };
}

export function buildDryRun(input: {
  orderId: string;
  roomName: string;
  pkg: CablePackage;
  locked: boolean;
  orderTotal: number | null;
  groupId?: string;
}): DryRunPreview {
  const groupId = input.groupId ?? "0";
  const lines = pushableLines(input.pkg).map((line) => ({
    productId: line.productId as number,
    name: line.name,
    quantity: line.quantity,
    post: linePostBody({
      orderId: input.orderId,
      groupId,
      productId: line.productId as number,
      quantity: line.quantity,
    }),
    patch: linePatchBody(),
  }));
  let refused: string | null = null;
  if (input.locked) refused = "This order's total is locked. Unlock it in Lasso before adding cable lines.";
  return {
    orderId: input.orderId,
    groupName: cableGroupName(input.roomName),
    locked: input.locked,
    writesEnabled: cablePackageWritesEnabled(),
    orderTotal: input.orderTotal,
    lines,
    refused,
  };
}

type Transport = (call: LassoCall) => Promise<{ status: number; body: unknown }>;

function createdId(body: unknown): string {
  if (Array.isArray(body)) return createdId(body[0]);
  if (!body || typeof body !== "object") return "";
  const record = body as Record<string, unknown>;
  const id = record.id ?? record.pk;
  if (typeof id === "number" && Number.isFinite(id)) return String(Math.trunc(id));
  if (typeof id === "string" && id.trim()) return id.trim();
  return "";
}

function orderTotal(body: unknown): number | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const value = record.list_price ?? record.charge_total ?? record.total;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function orderLocked(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  return (body as Record<string, unknown>).charge_total_locked === true;
}

async function defaultTransport(call: LassoCall): Promise<{ status: number; body: unknown }> {
  if (call.method === "GET") {
    const page = await lassoRequest(`${lassoBase()}${call.path}`, { method: "GET" });
    return { status: page.status, body: page.body };
  }
  if (!cablePackageWritesEnabled()) {
    throw new UserFacingError("Cable package writes to Lasso are turned off.", 409);
  }
  const headers: Record<string, string> = {
    Accept: "application/json",
    "LASSO-APIKEY": lassoAuthorization(),
    "Content-Type": "application/json",
  };
  const response = await fetch(`${lassoBase()}${call.path}`, {
    method: call.method,
    headers,
    body: call.body ? JSON.stringify(call.body) : undefined,
    cache: "no-store",
  });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 300) };
    }
  }
  return { status: response.status, body };
}

export type PushResult = {
  dryRun: boolean;
  sent: boolean;
  preview: DryRunPreview;
  message: string;
  createdLineIds: string[];
  totalBefore: number | null;
  totalAfter: number | null;
};

/**
 * Dry-run always. A live push POSTs each line, immediately PATCHes rate and
 * charge quantity back to zero, then re-reads the order and requires the total
 * to be unchanged. Locked orders are refused.
 */
export async function pushCablePackage(
  input: {
    orderId: string;
    roomName: string;
    pkg: CablePackage;
    live: boolean;
  },
  deps?: { transport?: Transport },
): Promise<PushResult> {
  const transport = deps?.transport ?? defaultTransport;
  const order = await transport({ method: "GET", path: `/orders/${encodeURIComponent(input.orderId)}` });
  if (order.status < 200 || order.status >= 300) {
    throw new UserFacingError("Lasso did not return that order.", 502);
  }
  const locked = orderLocked(order.body);
  const totalBefore = orderTotal(order.body);
  const preview = buildDryRun({
    orderId: input.orderId,
    roomName: input.roomName,
    pkg: input.pkg,
    locked,
    orderTotal: totalBefore,
  });

  if (!input.live || !cablePackageWritesEnabled()) {
    return {
      dryRun: true,
      sent: false,
      preview,
      message: locked
        ? preview.refused ?? "Dry run only."
        : "Dry run only. Lasso was not changed.",
      createdLineIds: [],
      totalBefore,
      totalAfter: totalBefore,
    };
  }
  if (locked) {
    return {
      dryRun: true,
      sent: false,
      preview,
      message: preview.refused ?? "This order is locked.",
      createdLineIds: [],
      totalBefore,
      totalAfter: totalBefore,
    };
  }

  const groups = await transport({ method: "GET", path: `/order_groups?order=${encodeURIComponent(input.orderId)}` });
  const groupRows = Array.isArray(groups.body)
    ? groups.body
    : groups.body && typeof groups.body === "object" && Array.isArray((groups.body as { results?: unknown[] }).results)
      ? ((groups.body as { results: unknown[] }).results)
      : [];
  const wanted = cableGroupName(input.roomName);
  let groupId = "";
  for (const row of groupRows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (typeof record.name === "string" && record.name.trim() === wanted) {
      groupId = createdId(record);
      break;
    }
  }
  if (!groupId) {
    const created = await transport({
      method: "POST",
      path: "/order_groups",
      body: { order: Number(input.orderId), name: wanted },
    });
    if (created.status < 200 || created.status >= 300) {
      throw new UserFacingError("Lasso did not create the cable package group.", 502);
    }
    groupId = createdId(created.body);
  }
  if (!groupId) throw new UserFacingError("Lasso did not return the cable package group.", 502);

  const createdLineIds: string[] = [];
  for (const line of pushableLines(input.pkg)) {
    const post = await transport({
      method: "POST",
      path: "/order_line_items",
      body: linePostBody({
        orderId: input.orderId,
        groupId,
        productId: line.productId as number,
        quantity: line.quantity,
      }),
    });
    if (post.status < 200 || post.status >= 300) {
      throw new UserFacingError(`Lasso did not add ${line.name}.`, 502);
    }
    const lineId = createdId(post.body);
    if (!lineId) throw new UserFacingError(`Lasso did not return the new line for ${line.name}.`, 502);
    const patch = await transport({
      method: "PATCH",
      path: `/order_line_items/${encodeURIComponent(lineId)}`,
      body: linePatchBody(),
    });
    if (patch.status < 200 || patch.status >= 300) {
      throw new UserFacingError(`Lasso added ${line.name}, but the $0 follow-up did not save.`, 502);
    }
    createdLineIds.push(lineId);
  }

  const after = await transport({ method: "GET", path: `/orders/${encodeURIComponent(input.orderId)}` });
  const totalAfter = orderTotal(after.body);
  if (totalBefore != null && totalAfter != null && totalBefore !== totalAfter) {
    throw new UserFacingError(
      `Cable lines were written, but the order total changed from ${totalBefore} to ${totalAfter}. Check the order in Lasso before continuing.`,
      502,
    );
  }

  preview.lines = buildDryRun({
    orderId: input.orderId,
    roomName: input.roomName,
    pkg: input.pkg,
    locked: false,
    orderTotal: totalAfter,
    groupId,
  }).lines;

  return {
    dryRun: false,
    sent: true,
    preview,
    message: "Cable lines were added at $0. The order total is unchanged.",
    createdLineIds,
    totalBefore,
    totalAfter,
  };
}
