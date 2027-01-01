import { after } from "next/server";
import { UserFacingError, friendlyError } from "../errors";
import { store } from "../store";
import { dateKey, formatWhen } from "../time";
import { attachEvents } from "./events";
import { readOrderLines, writeOrderLines } from "./line-cache";
import { lassoConfigured, lassoList, lassoRequest, type LassoPage } from "./lasso";
import { groupJobs, groupLineItems, jobCards, normalizeOrder, visibleOrders, type JobGroup, type JobKind, type LineGroup, type WarehouseOrder } from "./orders";
import { sampleGroups, sampleLines, sampleOrders } from "./sample";
import { readAllSheets } from "./pull-store";
import { readAllStarts, readStarts, type JobStart } from "./starts";

const ORDERS_KEY = "warehouse:lasso:orders:v2";
const ORDERS_STALE = "warehouse:lasso:orders:stale:v2";
const LEGACY_ORDERS_KEY = "warehouse:lasso:orders";
const LEGACY_STALE_KEY = "warehouse:lasso:orders:stale";
const PRODUCTS_KEY = "warehouse:lasso:products";
const PRODUCT_META = "warehouse:lasso:products:meta";
const PRODUCT_LOCK = "warehouse:lasso:products:lock";
const ORDER_TTL = 180;
const STALE_TTL = 60 * 60 * 24;
/** Served job lists are at most this old. A background refresh runs at most once per window. */
const LIST_TTL = 180;
const PRODUCT_TTL = 6 * 60 * 60;
const PRODUCT_REFRESH_AFTER_MS = 60 * 60 * 1000;
const PRODUCT_CHUNK = 100;
const REFRESH_WARNING_KEY = "warehouse:joblist:refresh-warning";

type CachedOrders = { orders: WarehouseOrder[]; fetchedAt: string };

type SavedList = {
  todayKey: string;
  orders: WarehouseOrder[];
  fetchedAt: string;
  sample: boolean;
  warning?: string;
};

type ProductMeta = { chunks: number; total: number; fetchedAt: string };

type ListFn = (path: string, query?: Record<string, string>) => Promise<unknown[]>;
type GetFn = (url: string) => Promise<LassoPage | null>;
type DeferFn = (work: () => Promise<void>) => void;

export type JobLoader = {
  now?: () => Date;
  list?: ListFn;
  get?: GetFn;
  defer?: DeferFn;
};

type ResolvedLoader = { now: () => Date; list: ListFn; get: GetFn; defer: DeferFn };

const refreshingLists = new Set<string>();
let refreshingProducts = false;

function deferAfterResponse(work: () => Promise<void>): void {
  const safe = () =>
    work().catch((error) => {
      console.error("Warehouse refresh failed", error instanceof Error ? error.message : error);
    });
  try {
    after(safe);
  } catch (error) {
    console.error("Warehouse refresh could not be deferred", error instanceof Error ? error.message : error);
    void safe();
  }
}

function resolveLoader(loader: JobLoader = {}): ResolvedLoader {
  return {
    now: loader.now ?? (() => new Date()),
    list: loader.list ?? ((path, query) => lassoList(path, query)),
    get: loader.get ?? ((url) => lassoRequest(url, { method: "GET" })),
    defer: loader.defer ?? deferAfterResponse,
  };
}

function lockToken(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function listKey(kind: JobKind, includeQuoting: boolean, stale = false): string {
  return `warehouse:joblist:${stale ? "stale:" : ""}v1:${kind}:${includeQuoting ? "quotes" : "confirmed"}`;
}

function listLockKey(kind: JobKind, includeQuoting: boolean): string {
  return `warehouse:joblist:lock:v1:${kind}:${includeQuoting ? "quotes" : "confirmed"}`;
}

export function jobListCacheKey(kind: JobKind, includeQuoting: boolean): string {
  return listKey(kind, includeQuoting, false);
}

function productChunkKey(index: number): string {
  return `${PRODUCTS_KEY}:chunk:${index}`;
}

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

function parseSaved(raw: string | null): SavedList | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SavedList;
    if (!parsed || typeof parsed.todayKey !== "string" || typeof parsed.fetchedAt !== "string" || !Array.isArray(parsed.orders)) return null;
    if (!parsed.orders.every((order) => order && typeof order.id === "string" && typeof order.statusId === "number")) return null;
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
  const keys: string[] = [];
  for (const kind of ["pull", "return"] as const) {
    for (const quoting of [false, true]) {
      keys.push(listKey(kind, quoting), listKey(kind, quoting, true), listLockKey(kind, quoting));
    }
  }
  await Promise.all(keys.map((key) => store.del(key)));
}

export async function clearProductCache(): Promise<void> {
  const meta = parseProductMeta(await store.get(PRODUCT_META));
  const chunks = Math.max(meta?.chunks ?? 0, 12);
  await store.del(PRODUCTS_KEY);
  await store.del(PRODUCT_META);
  await store.del(PRODUCT_LOCK);
  await Promise.all(Array.from({ length: chunks }, (_, index) => store.del(productChunkKey(index))));
}

export async function loadOrders(refresh = false, loader: JobLoader = {}): Promise<{ orders: WarehouseOrder[]; sample: boolean; fetchedAt: string; warning?: string }> {
  if (!lassoConfigured()) {
    return { orders: sampleOrders(), sample: true, fetchedAt: new Date().toISOString() };
  }
  const list = resolveLoader(loader).list;
  await dropLegacyOrderCache().catch(() => undefined);
  if (!refresh) {
    const cached = parseOrders(await store.get(ORDERS_KEY));
    if (cached) return { ...cached, sample: false };
  }
  try {
    const rows = await list("/orders");
    const orders = rows.map((row) => normalizeOrder(row)).filter((order): order is WarehouseOrder => Boolean(order));
    const payload = { orders, fetchedAt: new Date().toISOString() };
    await store.set(ORDERS_KEY, JSON.stringify(payload), ORDER_TTL);
    await store.set(ORDERS_STALE, JSON.stringify(payload), STALE_TTL);
    return { ...payload, sample: false };
  } catch (error) {
    const current = parseOrders(await store.get(ORDERS_KEY));
    const stale = current ?? parseOrders(await store.get(ORDERS_STALE));
    if (stale) {
      return {
        ...stale,
        sample: false,
        warning: refresh ? refreshNotice(stale.fetchedAt) : `${friendlyError(error, "Lasso didn't answer.")} Showing the last saved list.`,
      };
    }
    throw error;
  }
}

function refreshNotice(fetchedAt: string): string {
  const when = new Date(fetchedAt);
  const label = Number.isNaN(when.getTime()) ? fetchedAt : formatWhen(when);
  return `Couldn't refresh, showing copy from ${label}`;
}

async function readRefreshWarning(): Promise<string | undefined> {
  const raw = await store.get(REFRESH_WARNING_KEY);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as { warning?: unknown };
    return typeof parsed.warning === "string" && parsed.warning.trim() ? parsed.warning : undefined;
  } catch {
    return raw;
  }
}

async function writeRefreshWarning(fetchedAt: string): Promise<string> {
  const warning = refreshNotice(fetchedAt);
  await store.set(REFRESH_WARNING_KEY, JSON.stringify({ fetchedAt, warning }), STALE_TTL);
  return warning;
}

async function decorate(groups: JobGroup[]): Promise<JobGroup[]> {
  const starts = await readAllStarts();
  const sheets = await readAllSheets();
  for (const group of groups) {
    for (const job of group.jobs) {
      job.started = Boolean(starts[`${job.orderId}:${job.kind}`]);
      job.progress = sheets[`${job.orderId}:${job.kind}`]?.status ?? null;
    }
  }
  return groups;
}

async function nameVisible(orders: WarehouseOrder[], kind: JobKind, includeQuoting: boolean, today: string, loader: ResolvedLoader): Promise<WarehouseOrder[]> {
  const visible = visibleOrders(orders, kind, includeQuoting, today);
  if (visible.length === 0) return visible;
  try {
    return await attachEvents(visible, loader.get);
  } catch (error) {
    console.error("Event names could not be loaded", error instanceof Error ? error.message : error);
    return visible;
  }
}

async function saveJobList(kind: JobKind, includeQuoting: boolean, saved: SavedList): Promise<void> {
  const body = JSON.stringify(saved);
  await store.set(listKey(kind, includeQuoting), body, LIST_TTL);
  if (!saved.warning) await store.set(listKey(kind, includeQuoting, true), body, STALE_TTL);
}

function groupsFrom(orders: WarehouseOrder[], kind: JobKind, includeQuoting: boolean, today: string): JobGroup[] {
  return groupJobs(jobCards(orders, kind, includeQuoting, today));
}

async function buildJobList(
  kind: JobKind,
  includeQuoting: boolean,
  refreshOrders: boolean,
  loader: ResolvedLoader,
): Promise<{ saved: SavedList; groups: JobGroup[] }> {
  const loaded = await loadOrders(refreshOrders, loader);
  const today = dateKey(loader.now());
  const named = loaded.sample ? visibleOrders(loaded.orders, kind, includeQuoting, today) : await nameVisible(loaded.orders, kind, includeQuoting, today, loader);
  const saved: SavedList = {
    todayKey: today,
    orders: named,
    fetchedAt: loaded.fetchedAt,
    sample: loaded.sample,
    warning: loaded.warning,
  };
  if (!loaded.sample) await saveJobList(kind, includeQuoting, saved);
  return { saved, groups: await decorate(groupsFrom(named, kind, includeQuoting, today)) };
}

function published(saved: SavedList, groups: JobGroup[], warning?: string) {
  return {
    sample: saved.sample,
    fetchedAt: saved.fetchedAt,
    warning: warning ?? saved.warning,
    groups,
  };
}

async function refreshJobList(kind: JobKind, includeQuoting: boolean, loader: ResolvedLoader): Promise<void> {
  const lock = listLockKey(kind, includeQuoting);
  const token = lockToken();
  const locked = await store.setNx(lock, token, LIST_TTL);
  if (!locked) return;
  try {
    const loaded = await loadOrders(true, loader);
    if ((await store.get(lock)) !== token) return;
    if (loaded.warning) {
      const existing = parseSaved(await store.get(listKey(kind, includeQuoting)));
      if (existing && !existing.warning) return;
    }
    const today = dateKey(loader.now());
    const named = await nameVisible(loaded.orders, kind, includeQuoting, today, loader);
    if ((await store.get(lock)) !== token) return;
    await saveJobList(kind, includeQuoting, {
      todayKey: today,
      orders: named,
      fetchedAt: loaded.fetchedAt,
      sample: false,
      warning: loaded.warning,
    });
    if (!loaded.warning) await store.del(REFRESH_WARNING_KEY);
  } catch (error) {
    console.error("Job list could not be refreshed", error instanceof Error ? error.message : error);
    if ((await store.get(lock)) === token) await store.del(lock);
  }
}

/** Manual refresh. Keeps the last good list when Lasso does not answer. */
export async function refreshWarehouseLists(loader: JobLoader = {}): Promise<{ ok: boolean; warning?: string }> {
  const resolved = resolveLoader(loader);
  if (!lassoConfigured()) return { ok: true };
  try {
    const loaded = await loadOrders(true, loader);
    if (loaded.warning) {
      return { ok: false, warning: await writeRefreshWarning(loaded.fetchedAt) };
    }
    const today = dateKey(resolved.now());
    for (const kind of ["pull", "return"] as const) {
      for (const quoting of [false, true]) {
        const named = await nameVisible(loaded.orders, kind, quoting, today, resolved);
        await saveJobList(kind, quoting, {
          todayKey: today,
          orders: named,
          fetchedAt: loaded.fetchedAt,
          sample: false,
        });
      }
    }
    await store.del(REFRESH_WARNING_KEY);
    return { ok: true };
  } catch (error) {
    const current = parseOrders(await store.get(ORDERS_KEY)) ?? parseOrders(await store.get(ORDERS_STALE));
    const list = parseSaved(await store.get(listKey("pull", false, true))) ?? parseSaved(await store.get(listKey("pull", false)));
    const fetchedAt = current?.fetchedAt ?? list?.fetchedAt;
    if (fetchedAt) return { ok: false, warning: await writeRefreshWarning(fetchedAt) };
    throw error;
  }
}

function scheduleRefresh(kind: JobKind, includeQuoting: boolean, loader: ResolvedLoader): void {
  const key = listKey(kind, includeQuoting);
  if (refreshingLists.has(key)) return;
  refreshingLists.add(key);
  const run = async () => {
    try {
      await refreshJobList(kind, includeQuoting, loader);
    } finally {
      refreshingLists.delete(key);
    }
  };
  try {
    loader.defer(run);
  } catch (error) {
    refreshingLists.delete(key);
    throw error;
  }
}

export async function loadJobList(kind: JobKind, includeQuoting: boolean, refresh = false, loader: JobLoader = {}): Promise<{
  sample: boolean;
  fetchedAt: string;
  warning?: string;
  groups: JobGroup[];
}> {
  const resolved = resolveLoader(loader);
  if (!lassoConfigured() || refresh) {
    const built = await buildJobList(kind, includeQuoting, refresh, resolved);
    return published(built.saved, built.groups);
  }
  const today = dateKey(resolved.now());
  const refreshWarning = await readRefreshWarning();
  const cached = parseSaved(await store.get(listKey(kind, includeQuoting)));
  if (cached && cached.todayKey === today) {
    scheduleRefresh(kind, includeQuoting, resolved);
    return published(cached, await decorate(groupsFrom(cached.orders, kind, includeQuoting, today)), refreshWarning);
  }
  try {
    const built = await buildJobList(kind, includeQuoting, false, resolved);
    return published(built.saved, built.groups, refreshWarning ?? built.saved.warning);
  } catch (error) {
    const stale = parseSaved(await store.get(listKey(kind, includeQuoting, true))) ?? cached;
    if (stale) {
      const warning = refreshWarning ?? `${friendlyError(error, "Lasso didn't answer.")} Showing the last saved list.`;
      return { sample: false, fetchedAt: stale.fetchedAt, warning, groups: await decorate(groupsFrom(stale.orders, kind, includeQuoting, today)) };
    }
    throw error;
  }
}

function parseProductMeta(raw: string | null): ProductMeta | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ProductMeta;
    if (!parsed || !Number.isInteger(parsed.chunks) || parsed.chunks < 0 || typeof parsed.fetchedAt !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function cachedProductById(id: string): Promise<Record<string, unknown> | null> {
  const cached = await readProducts();
  if (!cached) return null;
  for (const row of cached.rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const product = row as Record<string, unknown>;
    const rowId = product.id ?? product.pk;
    if (String(rowId) === id) return product;
  }
  return null;
}

async function readProducts(): Promise<{ rows: unknown[]; fetchedAt: string } | null> {
  const meta = parseProductMeta(await store.get(PRODUCT_META));
  if (meta) {
    const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, index) => store.get(productChunkKey(index))));
    if (parts.every((part) => part != null)) {
      const rows: unknown[] = [];
      for (const part of parts) {
        try {
          const parsed = JSON.parse(part as string) as unknown;
          if (!Array.isArray(parsed)) return null;
          rows.push(...parsed);
        } catch {
          return null;
        }
      }
      return { rows, fetchedAt: meta.fetchedAt };
    }
  }
  const legacy = await store.get(PRODUCTS_KEY);
  if (!legacy) return null;
  try {
    const parsed = JSON.parse(legacy) as unknown;
    if (!Array.isArray(parsed)) return null;
    return { rows: parsed, fetchedAt: new Date(0).toISOString() };
  } catch {
    return null;
  }
}

async function writeProducts(rows: unknown[]): Promise<void> {
  const previous = parseProductMeta(await store.get(PRODUCT_META));
  const chunks: unknown[][] = [];
  for (let index = 0; index < rows.length; index += PRODUCT_CHUNK) chunks.push(rows.slice(index, index + PRODUCT_CHUNK));
  if (chunks.length === 0) chunks.push([]);
  await Promise.all(chunks.map((chunk, index) => store.set(productChunkKey(index), JSON.stringify(chunk), PRODUCT_TTL)));
  await store.set(
    PRODUCT_META,
    JSON.stringify({ chunks: chunks.length, total: rows.length, fetchedAt: new Date().toISOString() } satisfies ProductMeta),
    PRODUCT_TTL,
  );
  await store.del(PRODUCTS_KEY);
  if (previous && previous.chunks > chunks.length) {
    await Promise.all(
      Array.from({ length: previous.chunks - chunks.length }, (_, index) => store.del(productChunkKey(chunks.length + index))),
    );
  }
}

function scheduleProductRefresh(loader: ResolvedLoader): void {
  if (refreshingProducts) return;
  refreshingProducts = true;
  const run = async () => {
    try {
      const locked = await store.setNx(PRODUCT_LOCK, lockToken(), 120);
      if (!locked) return;
      try {
        await writeProducts(await loader.list("/products"));
      } catch (error) {
        console.error("Product list could not be refreshed", error instanceof Error ? error.message : error);
        await store.del(PRODUCT_LOCK);
      }
    } finally {
      refreshingProducts = false;
    }
  };
  try {
    loader.defer(run);
  } catch (error) {
    refreshingProducts = false;
    throw error;
  }
}

async function loadProducts(loader: ResolvedLoader): Promise<unknown[]> {
  const cached = await readProducts();
  if (cached) {
    const fetched = new Date(cached.fetchedAt).getTime();
    if (!Number.isFinite(fetched) || loader.now().getTime() - fetched >= PRODUCT_REFRESH_AFTER_MS) scheduleProductRefresh(loader);
    return cached.rows;
  }
  const rows = await loader.list("/products");
  await writeProducts(rows);
  return rows;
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

export type JobDetail = {
  sample: boolean;
  order: WarehouseOrder;
  groups: LineGroup[];
  starts: { pull?: JobStart; return?: JobStart };
};

async function loadLines(orderId: string, loader: ResolvedLoader): Promise<{ groups: unknown[]; lines: unknown[] }> {
  const cached = await readOrderLines(orderId);
  if (cached) return cached;
  const [groups, lines] = await Promise.all([
    loader.list("/order_groups", { order: orderId }),
    loader.list("/order_line_items", { order: orderId }),
  ]);
  await writeOrderLines(orderId, { groups, lines });
  return { groups, lines };
}

export async function loadJob(orderId: string, loader: JobLoader = {}): Promise<JobDetail | null> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) return null;
  const resolved = resolveLoader(loader);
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
  const { orders } = await loadOrders(false, loader);
  const found = orders.find((item) => item.id === orderId);
  if (!found) return null;
  let order = found;
  try {
    const [named] = await attachEvents([found], resolved.get);
    if (named) order = named;
  } catch (error) {
    console.error("Event names could not be loaded", error instanceof Error ? error.message : error);
  }
  let groups: unknown[] = [];
  let lines: unknown[] = [];
  try {
    const loaded = await loadLines(orderId, resolved);
    groups = loaded.groups;
    lines = loaded.lines;
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    throw new UserFacingError("The line items could not be loaded.", 502);
  }
  let products: unknown[] = [];
  try {
    products = await loadProducts(resolved);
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
