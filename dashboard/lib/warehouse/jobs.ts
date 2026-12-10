import { UserFacingError, friendlyError } from "../errors";
import { store } from "../store";
import { dateKey } from "../time";
import { attachEvents } from "./events";
import { lassoConfigured, lassoList } from "./lasso";
import { groupJobs, groupLineItems, jobCards, normalizeOrder, type JobGroup, type JobKind, type LineGroup, type WarehouseOrder } from "./orders";
import { sampleGroups, sampleLines, sampleOrders } from "./sample";
import { readAllSheets } from "./pull-store";
import { readAllStarts, readStarts, type JobStart } from "./starts";

const ORDERS_KEY = "warehouse:lasso:orders:v2";
const ORDERS_STALE = "warehouse:lasso:orders:stale:v2";
const LEGACY_ORDERS_KEY = "warehouse:lasso:orders";
const LEGACY_STALE_KEY = "warehouse:lasso:orders:stale";
const PRODUCTS_KEY = "warehouse:lasso:products";
const ORDER_TTL = 180;
const STALE_TTL = 60 * 60 * 24;
const PRODUCT_TTL = 600;

type CachedOrders = { orders: WarehouseOrder[]; fetchedAt: string };

function parseOrders(raw: string | null): CachedOrders | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedOrders;
    if (!parsed || !Array.isArray(parsed.orders)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function dropLegacyOrderCache(): Promise<void> {
  await store.del(LEGACY_ORDERS_KEY);
  await store.del(LEGACY_STALE_KEY);
}

export async function clearOrderCache(): Promise<void> {
  await dropLegacyOrderCache();
  await store.del(ORDERS_KEY);
  await store.del(ORDERS_STALE);
}

export async function loadOrders(refresh = false): Promise<{ orders: WarehouseOrder[]; sample: boolean; fetchedAt: string; warning?: string }> {
  if (!lassoConfigured()) {
    return { orders: sampleOrders(), sample: true, fetchedAt: new Date().toISOString() };
  }
  await dropLegacyOrderCache().catch(() => undefined);
  if (refresh) await store.del(ORDERS_KEY);
  if (!refresh) {
    const cached = parseOrders(await store.get(ORDERS_KEY));
    if (cached) return { ...cached, sample: false };
  }
  try {
    const rows = await lassoList("/orders");
    const normalized = rows.map((row) => normalizeOrder(row)).filter((order): order is WarehouseOrder => Boolean(order));
    let orders = normalized;
    try {
      orders = await attachEvents(normalized);
    } catch (error) {
      console.error("Event names could not be loaded", error instanceof Error ? error.message : error);
    }
    const payload = { orders, fetchedAt: new Date().toISOString() };
    await store.set(ORDERS_KEY, JSON.stringify(payload), ORDER_TTL);
    await store.set(ORDERS_STALE, JSON.stringify(payload), STALE_TTL);
    return { ...payload, sample: false };
  } catch (error) {
    const stale = parseOrders(await store.get(ORDERS_STALE));
    if (stale) {
      return {
        ...stale,
        sample: false,
        warning: `${friendlyError(error, "Lasso didn't answer.")} Showing the last saved list.`,
      };
    }
    throw error;
  }
}

export async function loadJobList(kind: JobKind, includeQuoting: boolean, refresh = false): Promise<{
  sample: boolean;
  fetchedAt: string;
  warning?: string;
  groups: JobGroup[];
}> {
  const loaded = await loadOrders(refresh);
  const today = dateKey(new Date());
  const groups = groupJobs(jobCards(loaded.orders, kind, includeQuoting, today));
  const starts = await readAllStarts();
  const sheets = await readAllSheets();
  for (const group of groups) {
    for (const job of group.jobs) {
      job.started = Boolean(starts[`${job.orderId}:${job.kind}`]);
      job.progress = sheets[`${job.orderId}:${job.kind}`]?.status ?? null;
    }
  }
  return {
    sample: loaded.sample,
    fetchedAt: loaded.fetchedAt,
    warning: loaded.warning,
    groups,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function orderRef(value: unknown): string {
  const row = record(value);
  if (!row) return "";
  const direct = row.order ?? row.order_id;
  if (typeof direct === "number" || typeof direct === "string") return String(direct);
  const nested = record(direct);
  if (nested && (typeof nested.id === "number" || typeof nested.id === "string")) return String(nested.id);
  return "";
}

function forOrder(rows: unknown[], orderId: string): unknown[] {
  const tagged = rows.filter((row) => orderRef(row) === orderId);
  if (tagged.length > 0) return tagged;
  const anyTagged = rows.some((row) => orderRef(row));
  return anyTagged ? [] : rows;
}

async function loadProducts(): Promise<unknown[]> {
  const cached = await store.get(PRODUCTS_KEY);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as unknown;
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Fetch again.
    }
  }
  const rows = await lassoList("/products");
  await store.set(PRODUCTS_KEY, JSON.stringify(rows), PRODUCT_TTL);
  return rows;
}

export type JobDetail = {
  sample: boolean;
  order: WarehouseOrder;
  groups: LineGroup[];
  starts: { pull?: JobStart; return?: JobStart };
};

export async function loadJob(orderId: string): Promise<JobDetail | null> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) return null;
  if (!lassoConfigured()) {
    const order = sampleOrders().find((item) => item.id === orderId);
    if (!order) return null;
    return {
      sample: true,
      order,
      groups: groupLineItems(sampleLines(orderId), sampleGroups(orderId), []),
      starts: await readStarts(orderId),
    };
  }
  const { orders } = await loadOrders(false);
  const order = orders.find((item) => item.id === orderId);
  if (!order) return null;
  let groups: unknown[] = [];
  let lines: unknown[] = [];
  let products: unknown[] = [];
  try {
    [groups, lines] = await Promise.all([
      lassoList("/order_groups", { order: orderId }),
      lassoList("/order_line_items", { order: orderId }),
    ]);
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    throw new UserFacingError("The line items could not be loaded.", 502);
  }
  try {
    products = await loadProducts();
  } catch {
    products = [];
  }
  return {
    sample: false,
    order,
    groups: groupLineItems(forOrder(lines, orderId), forOrder(groups, orderId), products),
    starts: await readStarts(orderId),
  };
}
