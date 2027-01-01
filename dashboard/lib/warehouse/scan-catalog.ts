import { after } from "next/server";
import { store } from "../store";
import { PRODUCT_TYPE_ITEM, productType } from "./asset-fields";
import { lassoConfigured, lassoList } from "./lasso";
import type { LineGroup } from "./orders";
import { sheetLinesFromGroups, type SheetLine } from "./pull-sheet";
import { productIdFrom } from "./rfid";

/**
 * Which order lines belong on a pull or return sheet.
 *
 * A resolved product is left off when it is tagged `no-scan`, when its
 * product_type is present and is not Normal (1), or when it has no serialized
 * item. Kits, consumables, packages, and containers are those other types.
 * A missing product id, or an id that is not in the catalog, stays. A missing
 * product_type is not treated as a kit: the line stays when a serialized item
 * exists and there is no no-scan tag, and it drops when nothing is serialized.
 * If this lookup fails, the sheet keeps every line.
 *
 * Bare tag ids have no name, so they are not treated as no-scan.
 */

export const SCAN_CATALOG_KEY = "warehouse:lasso:scan-catalog:v1";
export const SCAN_CATALOG_STALE_KEY = "warehouse:lasso:scan-catalog:stale:v1";
export const SCAN_CATALOG_LOCK = "warehouse:lasso:scan-catalog:lock";
/** Long enough that opening a sheet does not recrawl Lasso, short enough that a new asset shows up. */
export const SCAN_CATALOG_TTL = 10 * 60;
export const SCAN_CATALOG_STALE_TTL = 60 * 60 * 24;

const SCAN_PAGE_LIMIT = 250;
const SCAN_LOCK_TTL = 180;
const LOCK_WAIT_ATTEMPTS = 24;
const LOCK_POLL_MS = 250;
const NO_SCAN_TAG = "no-scan";
const TAG_TEXT_KEYS = ["name", "tag", "tag_name", "label", "title", "slug", "value"];

export type ScanProduct = {
  id: string;
  productType: number | null;
  noScan: boolean;
};

export type ScanCatalog = {
  products: ReadonlyMap<string, ScanProduct>;
  serializedIds: ReadonlySet<string>;
};

export type ScanCache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del?(key: string): Promise<void>;
  setNx?(key: string, value: string, ttlSeconds: number): Promise<boolean>;
};

export type ScanCatalogDeps = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  cache?: ScanCache;
  /** Test double for `/products` and `/serialized_items`. */
  list?: (path: string) => Promise<unknown[]>;
  pageLimit?: number;
  defer?: (work: () => Promise<void>) => void;
};

type CachedScanCatalog = {
  products: ScanProduct[];
  serializedIds: string[];
};

let pending: Promise<ScanCatalog | null> | null = null;
let refreshingCatalog = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function productRowId(record: Record<string, unknown>): string {
  const value = record.id ?? record.pk;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(Math.trunc(value));
  if (typeof value === "string" && /^\d+$/.test(value.trim()) && value.trim() !== "0") return value.trim();
  return "";
}

function splitTag(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function collectTagNames(value: unknown, depth: number): string[] {
  if (depth > 4 || value == null) return [];
  if (typeof value === "string") return splitTag(value);
  if (typeof value === "number" || typeof value === "boolean") return [];
  if (Array.isArray(value)) return value.flatMap((item) => collectTagNames(item, depth + 1));
  if (!isRecord(value)) return [];
  const names: string[] = [];
  for (const key of TAG_TEXT_KEYS) {
    if (key in value) names.push(...collectTagNames(value[key], depth + 1));
  }
  if ("tags" in value) names.push(...collectTagNames(value.tags, depth + 1));
  return names;
}

/** Case-insensitive match on `no-scan` after trimming. Tag ids with no name do not match. */
export function hasNoScanTag(value: unknown): boolean {
  return collectTagNames(value, 0).some((name) => name.toLowerCase() === NO_SCAN_TAG);
}

function tagSource(record: Record<string, unknown>): unknown {
  if ("product_tags" in record && record.product_tags != null) return record.product_tags;
  if ("productTags" in record && record.productTags != null) return record.productTags;
  if ("tags" in record && record.tags != null) return record.tags;
  return null;
}

export function toScanProduct(row: unknown): ScanProduct | null {
  if (!isRecord(row)) return null;
  const id = productRowId(row);
  if (!id) return null;
  return {
    id,
    productType: productType(row),
    noScan: hasNoScanTag(tagSource(row)),
  };
}

export function serializedProductId(row: unknown): string {
  if (!isRecord(row)) return "";
  const id = productIdFrom(row);
  if (!/^\d+$/.test(id) || id === "0") return "";
  return id;
}

export function catalogFromRows(productRows: readonly unknown[], serializedRows: readonly unknown[]): ScanCatalog {
  const products: ScanProduct[] = [];
  const seen = new Set<string>();
  for (const row of productRows) {
    const product = toScanProduct(row);
    if (!product || seen.has(product.id)) continue;
    seen.add(product.id);
    products.push(product);
  }
  const serializedIds = new Set<string>();
  for (const row of serializedRows) {
    const id = serializedProductId(row);
    if (id) serializedIds.add(id);
  }
  return { products: new Map(products.map((product) => [product.id, product])), serializedIds };
}

/**
 * Keep a line we cannot prove is non-scannable.
 * Known products drop for a no-scan tag, a non-normal type, or no serialized item.
 */
export function isScannableLine(line: { productId: string }, catalog: ScanCatalog): boolean {
  const id = line.productId.trim();
  if (!/^\d+$/.test(id)) return true;
  const product = catalog.products.get(id);
  if (!product) return true;
  if (product.noScan) return false;
  if (product.productType !== null && product.productType !== PRODUCT_TYPE_ITEM) return false;
  return catalog.serializedIds.has(id);
}

export function filterScannableGroups(groups: readonly LineGroup[], catalog: ScanCatalog): LineGroup[] {
  const filtered: LineGroup[] = [];
  for (const group of groups) {
    const lines = group.lines.filter((line) => isScannableLine(line, catalog));
    if (lines.length === 0) continue;
    filtered.push({ id: group.id, name: group.name, lines });
  }
  return filtered;
}

function assertReadable(productRows: readonly unknown[], serializedRows: readonly unknown[], catalog: ScanCatalog): void {
  if (productRows.some(isRecord) && catalog.products.size === 0) {
    throw new Error("Lasso products did not include ids.");
  }
  if (serializedRows.length > 0 && catalog.serializedIds.size === 0) {
    throw new Error("Lasso serialized items did not include product ids.");
  }
}

function serializeCatalog(catalog: ScanCatalog): string {
  const body: CachedScanCatalog = {
    products: [...catalog.products.values()].map((product) => ({
      id: product.id,
      productType: product.productType,
      noScan: product.noScan,
    })),
    serializedIds: [...catalog.serializedIds],
  };
  return JSON.stringify(body);
}

function parseScanCatalog(raw: string): ScanCatalog | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed) || !Array.isArray(parsed.products) || !Array.isArray(parsed.serializedIds)) return null;
    const products: ScanProduct[] = [];
    for (const row of parsed.products) {
      if (!isRecord(row)) return null;
      if (typeof row.id !== "string" || !/^\d+$/.test(row.id) || row.id === "0") return null;
      if (row.productType !== null && (typeof row.productType !== "number" || !Number.isInteger(row.productType))) return null;
      if (typeof row.noScan !== "boolean") return null;
      products.push({ id: row.id, productType: row.productType, noScan: row.noScan });
    }
    const serializedIds: string[] = [];
    for (const id of parsed.serializedIds) {
      if (typeof id !== "string" || !/^\d+$/.test(id) || id === "0") return null;
      serializedIds.push(id);
    }
    return catalogFromRows(
      products.map((product) => ({ id: product.id, product_type: product.productType, product_tags: product.noScan ? [NO_SCAN_TAG] : [] })),
      serializedIds.map((id) => ({ product: Number(id) })),
    );
  } catch {
    return null;
  }
}

async function readCached(cache: ScanCache, stale = false): Promise<ScanCatalog | null> {
  try {
    const raw = await cache.get(stale ? SCAN_CATALOG_STALE_KEY : SCAN_CATALOG_KEY);
    if (!raw) return null;
    return parseScanCatalog(raw);
  } catch {
    return null;
  }
}

async function writeCatalog(cache: ScanCache, catalog: ScanCatalog): Promise<void> {
  const body = serializeCatalog(catalog);
  await cache.set(SCAN_CATALOG_KEY, body, SCAN_CATALOG_TTL);
  await cache.set(SCAN_CATALOG_STALE_KEY, body, SCAN_CATALOG_STALE_TTL);
}

function deferCatalogRefresh(deps: ScanCatalogDeps | undefined, work: () => Promise<void>): void {
  if (deps?.defer) {
    deps.defer(work);
    return;
  }
  const safe = () =>
    work().catch((error) => {
      console.error("Scan catalog refresh failed", error instanceof Error ? error.message : error);
    });
  try {
    after(safe);
  } catch {
    void safe();
  }
}

function scheduleCatalogRefresh(deps: ScanCatalogDeps | undefined, cache: ScanCache): void {
  if (refreshingCatalog) return;
  refreshingCatalog = true;
  deferCatalogRefresh(deps, async () => {
    let locked = false;
    try {
      if (cache.setNx) {
        locked = await cache.setNx(SCAN_CATALOG_LOCK, "1", SCAN_LOCK_TTL);
        if (!locked) return;
      }
      const catalog = await fetchCatalog(deps);
      await writeCatalog(cache, catalog);
    } catch (error) {
      console.error("Scan catalog could not be refreshed", error instanceof Error ? error.message : error);
    } finally {
      if (locked && cache.del) {
        try {
          await cache.del(SCAN_CATALOG_LOCK);
        } catch {
          // The lock expires on its own.
        }
      }
      refreshingCatalog = false;
    }
  });
}

async function listRows(path: string, deps: ScanCatalogDeps | undefined): Promise<unknown[]> {
  if (deps?.list) return deps.list(path);
  return lassoList(path, {}, {
    fetchImpl: deps?.fetchImpl,
    sleep: deps?.sleep,
    pageLimit: deps?.pageLimit ?? SCAN_PAGE_LIMIT,
    complete: true,
  });
}

async function fetchCatalog(deps?: ScanCatalogDeps): Promise<ScanCatalog> {
  const productRows = await listRows("/products", deps);
  const serializedRows = await listRows("/serialized_items", deps);
  const catalog = catalogFromRows(productRows, serializedRows);
  assertReadable(productRows, serializedRows, catalog);
  return catalog;
}

async function waitForCached(cache: ScanCache, sleep?: (ms: number) => Promise<void>): Promise<ScanCatalog | null> {
  const pause = sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; attempt < LOCK_WAIT_ATTEMPTS; attempt += 1) {
    await pause(LOCK_POLL_MS);
    const ready = await readCached(cache);
    if (ready) return ready;
  }
  return null;
}

async function readScanCatalog(deps?: ScanCatalogDeps): Promise<ScanCatalog | null> {
  if (!lassoConfigured()) return null;
  const cache = deps?.cache ?? store;
  const cached = await readCached(cache);
  if (cached) return cached;
  const stale = await readCached(cache, true);
  if (stale) {
    scheduleCatalogRefresh(deps, cache);
    return stale;
  }

  let locked = false;
  try {
    if (cache.setNx) {
      locked = await cache.setNx(SCAN_CATALOG_LOCK, "1", SCAN_LOCK_TTL);
      if (!locked) return (await waitForCached(cache, deps?.sleep)) ?? (await readCached(cache, true));
    }
    const again = await readCached(cache);
    if (again) return again;
    const catalog = await fetchCatalog(deps);
    try {
      await writeCatalog(cache, catalog);
    } catch (error) {
      console.error("Scan catalog could not be cached", error instanceof Error ? error.message : error);
    }
    return catalog;
  } catch (error) {
    console.error("Scan catalog could not be loaded", error instanceof Error ? error.message : error);
    return null;
  } finally {
    if (locked && cache.del) {
      try {
        await cache.del(SCAN_CATALOG_LOCK);
      } catch {
        // The lock expires on its own.
      }
    }
  }
}

/** Product metadata and the serialized product ids. Fresh cache is instant; a stale list is served while it reloads. */
export function loadScanCatalog(deps?: ScanCatalogDeps): Promise<ScanCatalog | null> {
  if (deps) return readScanCatalog(deps);
  if (!pending) {
    pending = readScanCatalog().finally(() => {
      pending = null;
    });
  }
  return pending;
}

/**
 * Required lines for a pull or return sheet.
 * Sample mode, a failed lookup, and an empty order skip the filter.
 */
export async function sheetLinesForGroups(groups: readonly LineGroup[], deps?: ScanCatalogDeps): Promise<SheetLine[]> {
  if (groups.every((group) => group.lines.length === 0)) return [];
  const catalog = await loadScanCatalog(deps);
  const visible = catalog ? filterScannableGroups(groups, catalog) : [...groups];
  return sheetLinesFromGroups(visible);
}
