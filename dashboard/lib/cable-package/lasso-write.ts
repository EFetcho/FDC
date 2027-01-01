import { UserFacingError } from "../errors";
import { store } from "../store";
import { invalidateOrderLines } from "../warehouse/line-cache";
import { lassoAuthorization, lassoBase, lassoRequest, nextListRequest, rowsFromBody } from "../warehouse/lasso";
import { pushableLines } from "./calculate";
import {
  acquirePushLock,
  cableLineKey,
  readPushRecord,
  releasePushLock,
  writePushRecord,
  type CablePushRecord,
  type CablePushStore,
} from "./push-record";
import type { CablePackage } from "./types";

export const CABLE_WAREHOUSE_ID = 947;

export type LassoCall = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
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

export type PushLineOutcome = {
  key: string;
  name: string;
  productId: number;
  quantity: number;
  lineId: string;
};

export type PushFailedLine = {
  key: string;
  name: string;
  productId: number;
  reason: string;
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
export function linePatchBody(quantity?: number): Record<string, string | number | boolean | null> {
  const body: Record<string, string | number | boolean | null> = {
    rate: 0,
    charge_quantity: 0,
    internal_only: true,
    quote_only: false,
  };
  if (quantity != null) body.quantity = quantity;
  return body;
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
  if (Array.isArray(record.results) && record.results.length > 0) return createdId(record.results[0]);
  return "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function looseId(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === "string" && value.trim()) return value.trim();
  const nested = asRecord(value);
  if (nested) return looseId(nested.id ?? nested.pk);
  return "";
}

function looseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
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

function lockToken(): string {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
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

async function listViaTransport(transport: Transport, path: string, query: Record<string, string>): Promise<unknown[]> {
  const first = new URL(path.startsWith("http") ? path : `https://cable.invalid${path.startsWith("/") ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(query)) first.searchParams.set(key, value);
  if (!first.searchParams.has("page_size")) first.searchParams.set("page_size", "100");
  const rows: unknown[] = [];
  let requestPath = `${first.pathname}${first.search}`;
  for (let page = 1; page <= 30; page++) {
    const result = await transport({ method: "GET", path: requestPath });
    if (result.status < 200 || result.status >= 300) {
      throw new UserFacingError("Lasso did not return the current order lines.", 502);
    }
    const batch = rowsFromBody(result.body);
    rows.push(...batch);
    const next = nextListRequest(result.body, rows.length, page);
    if (!next) break;
    if (next.url) {
      try {
        const parsed = new URL(next.url, "https://fdcav.api.lasso.io");
        let nextPath = parsed.pathname;
        const marker = "/api/nx/v1";
        const index = nextPath.indexOf(marker);
        if (index >= 0) nextPath = nextPath.slice(index + marker.length) || "/";
        if (!nextPath.startsWith("/")) nextPath = `/${nextPath}`;
        requestPath = `${nextPath}${parsed.search}`;
      } catch {
        break;
      }
      continue;
    }
    first.searchParams.set("page", String(next.page));
    requestPath = `${first.pathname}${first.search}`;
  }
  return rows;
}

type ExistingLine = {
  id: string;
  productId: number;
  quantity: number;
  groupId: string;
  internalOnly: boolean;
};

function parseExistingLine(value: unknown): ExistingLine | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = createdId(record);
  const productId = looseNumber(record.product ?? record.product_id);
  if (!id || productId == null) return null;
  return {
    id,
    productId: Math.trunc(productId),
    quantity: looseNumber(record.quantity) ?? 0,
    groupId: looseId(record.order_group ?? record.order_group_id),
    internalOnly: record.internal_only === true,
  };
}

function findGroupId(rows: unknown[], wanted: string): string {
  for (const row of rows) {
    const record = asRecord(row);
    if (!record) continue;
    if (typeof record.name === "string" && record.name.trim() === wanted) return createdId(record);
  }
  return "";
}

async function ensureGroup(
  transport: Transport,
  orderId: string,
  roomName: string,
): Promise<{ groupId: string; created: boolean }> {
  const wanted = cableGroupName(roomName);
  const listed = await listViaTransport(transport, "/order_groups", { order: orderId });
  const existing = findGroupId(listed, wanted);
  if (existing) return { groupId: existing, created: false };
  const created = await transport({
    method: "POST",
    path: "/order_groups",
    body: { order: Number(orderId), name: wanted },
  });
  if (created.status < 200 || created.status >= 300) {
    throw new UserFacingError("Lasso did not create the cable package group.", 502);
  }
  let groupId = createdId(created.body);
  if (!groupId) {
    const again = await listViaTransport(transport, "/order_groups", { order: orderId });
    groupId = findGroupId(again, wanted);
  }
  if (!groupId) throw new UserFacingError("Lasso did not return the cable package group.", 502);
  return { groupId, created: true };
}

async function loadGroupLines(transport: Transport, orderId: string, groupId: string): Promise<ExistingLine[]> {
  const rows = await listViaTransport(transport, "/order_line_items", { order: orderId });
  return rows
    .map(parseExistingLine)
    .filter((line): line is ExistingLine => line != null && line.groupId === groupId);
}

async function patchZero(
  transport: Transport,
  lineId: string,
  name: string,
  quantity?: number,
): Promise<void> {
  const patch = await transport({
    method: "PATCH",
    path: `/order_line_items/${encodeURIComponent(lineId)}`,
    body: linePatchBody(quantity),
  });
  if (patch.status < 200 || patch.status >= 300) {
    throw new UserFacingError(`Lasso added ${name}, but the $0 follow-up did not save.`, 502);
  }
}

async function recoverCreatedLine(
  transport: Transport,
  orderId: string,
  groupId: string,
  productId: number,
  beforeIds: Set<string>,
): Promise<ExistingLine | null> {
  const lines = await loadGroupLines(transport, orderId, groupId);
  return lines.find((line) => !beforeIds.has(line.id) && line.productId === productId) ?? null;
}

async function createLine(
  transport: Transport,
  input: { orderId: string; groupId: string; productId: number; quantity: number; name: string },
): Promise<string> {
  const before = await loadGroupLines(transport, input.orderId, input.groupId);
  const beforeIds = new Set(before.map((line) => line.id));
  let post: { status: number; body: unknown } | null = null;
  try {
    post = await transport({
      method: "POST",
      path: "/order_line_items",
      body: linePostBody({
        orderId: input.orderId,
        groupId: input.groupId,
        productId: input.productId,
        quantity: input.quantity,
      }),
    });
  } catch {
    const recovered = await recoverCreatedLine(transport, input.orderId, input.groupId, input.productId, beforeIds);
    if (recovered) return recovered.id;
    throw new UserFacingError(`Lasso did not add ${input.name}.`, 502);
  }
  if (!post || post.status < 200 || post.status >= 300) {
    const recovered = await recoverCreatedLine(transport, input.orderId, input.groupId, input.productId, beforeIds);
    if (recovered) return recovered.id;
    throw new UserFacingError(`Lasso did not add ${input.name}.`, 502);
  }
  const lineId = createdId(post.body);
  if (lineId) return lineId;
  const recovered = await recoverCreatedLine(transport, input.orderId, input.groupId, input.productId, beforeIds);
  if (recovered) return recovered.id;
  throw new UserFacingError(`Lasso did not return the new line for ${input.name}.`, 502);
}

async function rollbackAdded(
  transport: Transport,
  lineIds: string[],
): Promise<{ rolledBack: string[]; leftover: string[] }> {
  const rolledBack: string[] = [];
  const leftover: string[] = [];
  for (const lineId of [...lineIds].reverse()) {
    try {
      const deleted = await transport({
        method: "DELETE",
        path: `/order_line_items/${encodeURIComponent(lineId)}`,
      });
      if (deleted.status === 204 || (deleted.status >= 200 && deleted.status < 300) || deleted.status === 404) {
        rolledBack.push(lineId);
      } else {
        leftover.push(lineId);
      }
    } catch {
      leftover.push(lineId);
    }
  }
  return { rolledBack, leftover };
}

function summarizeMessage(input: {
  added: PushLineOutcome[];
  alreadyThere: PushLineOutcome[];
  failed: PushFailedLine[];
  rolledBack: boolean;
  leftover: string[];
}): string {
  const parts = [
    `Added ${input.added.length}.`,
    `Already on the order: ${input.alreadyThere.length}.`,
    `Failed: ${input.failed.length}.`,
  ];
  if (input.failed.length === 0) {
    if (input.added.length === 0) return `Nothing new to add. ${parts.join(" ")} The order total is unchanged.`;
    return `Cable lines were added at $0. ${parts.join(" ")} The order total is unchanged.`;
  }
  const failedNames = input.failed.map((line) => line.name).join(", ");
  if (input.rolledBack) {
    return `${parts.join(" ")} Lasso failed on ${failedNames}. Lines added in this push were removed. You can retry.`;
  }
  if (input.leftover.length > 0) {
    return `${parts.join(" ")} Lasso failed on ${failedNames}. ${input.leftover.length} line(s) from this push are still on the order. Retry will add only what is missing.`;
  }
  return `${parts.join(" ")} Lasso failed on ${failedNames}.`;
}

export type PushResult = {
  dryRun: boolean;
  sent: boolean;
  preview: DryRunPreview;
  message: string;
  createdLineIds: string[];
  added: PushLineOutcome[];
  alreadyThere: PushLineOutcome[];
  failed: PushFailedLine[];
  rolledBack: boolean;
  leftoverLineIds: string[];
  totalBefore: number | null;
  totalAfter: number | null;
};

function emptyOutcomes(): Pick<PushResult, "added" | "alreadyThere" | "failed" | "rolledBack" | "leftoverLineIds"> {
  return { added: [], alreadyThere: [], failed: [], rolledBack: false, leftoverLineIds: [] };
}

/**
 * Dry-run always. A live push diffs the desired cable lines against the Lasso
 * order, adds only what is missing, and records each line so a retry cannot
 * duplicate it. Concurrent pushes for the same room are locked. A failure
 * midway rolls back lines added in that run when Lasso allows it.
 */
export async function pushCablePackage(
  input: {
    orderId: string;
    roomId?: string;
    roomName: string;
    pkg: CablePackage;
    live: boolean;
  },
  deps?: { transport?: Transport; records?: CablePushStore },
): Promise<PushResult> {
  const transport = deps?.transport ?? defaultTransport;
  const records = deps?.records ?? store;
  const roomId = (input.roomId ?? input.roomName).trim() || input.roomName;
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
      ...emptyOutcomes(),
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
      ...emptyOutcomes(),
      totalBefore,
      totalAfter: totalBefore,
    };
  }

  const token = lockToken();
  const lockedPush = await acquirePushLock(input.orderId, roomId, token, records);
  if (!lockedPush) {
    throw new UserFacingError("A push for this room is already running. Wait for it to finish, then retry.", 409);
  }

  const added: PushLineOutcome[] = [];
  const alreadyThere: PushLineOutcome[] = [];
  const failed: PushFailedLine[] = [];
  const addedThisRun: string[] = [];
  const record: CablePushRecord = await readPushRecord(input.orderId, roomId, records);
  let groupId = "";

  try {
    record.status = "in_progress";
    record.addedThisRun = [];
    await writePushRecord(record, records);

    const group = await ensureGroup(transport, input.orderId, input.roomName);
    groupId = group.groupId;
    record.groupId = groupId;
    await writePushRecord(record, records);

    let existing = await loadGroupLines(transport, input.orderId, groupId);
    const claimed = new Set<string>();

    const desired = pushableLines(input.pkg);
    for (const line of desired) {
      const productId = line.productId as number;
      const key = cableLineKey(input.orderId, roomId, line.id);
      const outcomeBase = { key, name: line.name, productId, quantity: line.quantity };
      try {
        const recordedId = record.lines[key]?.lineId;
        let match = recordedId ? existing.find((row) => row.id === recordedId && !claimed.has(row.id)) : undefined;
        if (!match) {
          match = existing.find((row) => !claimed.has(row.id) && row.productId === productId);
        }
        if (match) {
          claimed.add(match.id);
          if (match.quantity !== line.quantity) {
            await patchZero(transport, match.id, line.name, line.quantity);
          } else {
            await patchZero(transport, match.id, line.name);
          }
          const outcome = { ...outcomeBase, lineId: match.id };
          alreadyThere.push(outcome);
          record.lines[key] = { key, lineId: match.id, productId, quantity: line.quantity, name: line.name };
          await writePushRecord(record, records);
          continue;
        }

        const lineId = await createLine(transport, {
          orderId: input.orderId,
          groupId,
          productId,
          quantity: line.quantity,
          name: line.name,
        });
        addedThisRun.push(lineId);
        record.addedThisRun = [...addedThisRun];
        record.lines[key] = { key, lineId, productId, quantity: line.quantity, name: line.name };
        await writePushRecord(record, records);
        await patchZero(transport, lineId, line.name);
        claimed.add(lineId);
        added.push({ ...outcomeBase, lineId });
        existing = await loadGroupLines(transport, input.orderId, groupId);
      } catch (error) {
        const reason = error instanceof UserFacingError ? error.message : `Lasso did not add ${line.name}.`;
        failed.push({ key, name: line.name, productId, reason });
        break;
      }
    }

    if (failed.length > 0) {
      const rollback = await rollbackAdded(transport, addedThisRun);
      const rolledBack = rollback.leftover.length === 0;
      if (rolledBack) {
        for (const lineId of addedThisRun) {
          for (const [key, row] of Object.entries(record.lines)) {
            if (row.lineId === lineId) delete record.lines[key];
          }
        }
        record.addedThisRun = [];
        record.status = "rolled_back";
      } else {
        record.addedThisRun = rollback.leftover;
        record.status = "partial";
      }
      await writePushRecord(record, records);
      await invalidateOrderLines(input.orderId).catch(() => undefined);
      return {
        dryRun: false,
        sent: false,
        preview,
        message: summarizeMessage({
          added: rolledBack ? [] : added,
          alreadyThere,
          failed,
          rolledBack,
          leftover: rollback.leftover,
        }),
        createdLineIds: rolledBack ? alreadyThere.map((line) => line.lineId) : [...alreadyThere, ...added].map((line) => line.lineId),
        added: rolledBack ? [] : added,
        alreadyThere,
        failed,
        rolledBack,
        leftoverLineIds: rollback.leftover,
        totalBefore,
        totalAfter: totalBefore,
      };
    }

    const after = await transport({ method: "GET", path: `/orders/${encodeURIComponent(input.orderId)}` });
    const totalAfter = orderTotal(after.body);
    if (totalBefore != null && totalAfter != null && totalBefore !== totalAfter) {
      const rollback = await rollbackAdded(transport, addedThisRun);
      if (rollback.leftover.length === 0) {
        for (const lineId of addedThisRun) {
          for (const [key, row] of Object.entries(record.lines)) {
            if (row.lineId === lineId) delete record.lines[key];
          }
        }
        record.status = "rolled_back";
        record.addedThisRun = [];
      } else {
        record.status = "partial";
        record.addedThisRun = rollback.leftover;
      }
      await writePushRecord(record, records);
      throw new UserFacingError(
        `Cable lines were written, but the order total changed from ${totalBefore} to ${totalAfter}. Check the order in Lasso before continuing.`,
        502,
      );
    }

    record.status = "complete";
    record.addedThisRun = [];
    await writePushRecord(record, records);
    await invalidateOrderLines(input.orderId).catch(() => undefined);

    preview.lines = buildDryRun({
      orderId: input.orderId,
      roomName: input.roomName,
      pkg: input.pkg,
      locked: false,
      orderTotal: totalAfter,
      groupId,
    }).lines;

    const createdLineIds = [...alreadyThere, ...added].map((line) => line.lineId);
    return {
      dryRun: false,
      sent: true,
      preview,
      message: summarizeMessage({ added, alreadyThere, failed, rolledBack: false, leftover: [] }),
      createdLineIds,
      added,
      alreadyThere,
      failed,
      rolledBack: false,
      leftoverLineIds: [],
      totalBefore,
      totalAfter,
    };
  } finally {
    await releasePushLock(input.orderId, roomId, token, records).catch(() => undefined);
  }
}
