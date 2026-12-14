import { UserFacingError } from "../errors";
import { requireWarehouseApi, type WarehouseViewer } from "./guard";
import {
  lassoBase,
  lassoConfigured,
  lassoList,
  lassoRequest,
  lassoWritesEnabled,
  lassoWritesEnabledFor,
  rowsFromBody,
  safeLassoUrl,
} from "./lasso";
import { store } from "../store";
import { createdId } from "./warehouse-adds";
import {
  PRODUCT_PAGE_LIMIT,
  epcConflictCount,
  manufacturerSerials,
  readBackConfirms,
  rowsForProduct,
  serializedItemBody,
  toAssetProduct,
  unserializedUnitCount,
  type AssetCreateInput,
  type AssetProduct,
  type SerializedItemBody,
} from "./asset-fields";

export const ASSET_ADDS_FLAG = "LASSO_ASSET_ADDS_ENABLED";
const PRODUCT_CACHE_KEY = "warehouse:lasso:asset-products:v1";
const PRODUCT_CACHE_TTL = 600;

/**
 * Off unless this flag and LASSO_WRITES_ENABLED are both explicitly on.
 * The add-asset form stays off the page until then.
 */
export function assetAddsEnabled(): boolean {
  return flagOn(process.env[ASSET_ADDS_FLAG]) && lassoWritesEnabled();
}

function flagOn(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

/** Page access plus the same live-write permission the RFID confirm already uses. */
export function assetAddsVisible(viewer: { email: string; role?: WarehouseViewer["role"] } | null | undefined): boolean {
  return assetAddsEnabled() && lassoWritesEnabledFor(viewer);
}

export async function requireAssetAdds(): Promise<WarehouseViewer> {
  const viewer = await requireWarehouseApi();
  if (!assetAddsEnabled()) throw new UserFacingError("Adding assets is turned off.", 404);
  if (!lassoWritesEnabledFor(viewer)) throw new UserFacingError("This account can't add assets in Lasso.", 403);
  return viewer;
}

export const SAMPLE_ASSET_PRODUCTS: AssetProduct[] = [
  { id: "101", name: "QSC K12.2" },
  { id: "102", name: "Shure SM58" },
  { id: "103", name: "Radial J48" },
];

const SAMPLE_SERIALS: Record<string, string[]> = {
  "101": ["A-100"],
};

const SAMPLE_UNTRACKED: Record<string, number> = {
  "102": 58,
};

export type ProductStock = {
  manufacturerSerials: string[];
  unserializedUnits: number;
};

export type AssetCreateResult = {
  id: string;
  message: string;
  demo: boolean;
};

type Cache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
};

export type AssetDeps = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  cache?: Cache;
  pageLimit?: number;
};

function sampleStock(productId: string): ProductStock {
  return {
    manufacturerSerials: SAMPLE_SERIALS[productId] ?? [],
    unserializedUnits: SAMPLE_UNTRACKED[productId] ?? 0,
  };
}

function parseCachedProducts(raw: string): AssetProduct[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const products: AssetProduct[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return null;
      const record = row as Record<string, unknown>;
      if (typeof record.id !== "string" || typeof record.name !== "string" || !record.id || !record.name) return null;
      products.push({ id: record.id, name: record.name });
    }
    return products;
  } catch {
    return null;
  }
}

function nextLink(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const next = (body as Record<string, unknown>).next;
  return typeof next === "string" && next.trim() ? next.trim() : null;
}

/**
 * `/products` ignores search and product_type. Load every page with `limit`,
 * follow `next`, then keep product_type 1.
 */
export async function fetchProductRows(deps?: AssetDeps): Promise<unknown[]> {
  const base = lassoBase();
  const rows: unknown[] = [];
  const seen = new Set<string>();
  let url: string | null = `${base}/products?limit=${PRODUCT_PAGE_LIMIT}`;
  for (let page = 0; page < 8 && url; page += 1) {
    if (seen.has(url)) break;
    seen.add(url);
    const result = await lassoRequest(url, { method: "GET" }, deps);
    if (result.status === 429) throw new UserFacingError("Lasso is limiting requests. Wait a minute, then try again.", 429);
    if (result.status === 401 || result.status === 403) throw new UserFacingError("Lasso refused the API key.", 502);
    if (result.status < 200 || result.status >= 300) throw new UserFacingError("Lasso didn't return the product list.", 502);
    rows.push(...rowsFromBody(result.body));
    const next = nextLink(result.body);
    url = next ? safeLassoUrl(next, base) : null;
  }
  return rows;
}

export async function loadAssetProducts(deps?: AssetDeps): Promise<AssetProduct[]> {
  if (!lassoConfigured()) return SAMPLE_ASSET_PRODUCTS;
  const cache = deps?.cache ?? store;
  const cached = await cache.get(PRODUCT_CACHE_KEY);
  if (cached) {
    const parsed = parseCachedProducts(cached);
    if (parsed) return parsed;
  }
  const products = (await fetchProductRows(deps))
    .map(toAssetProduct)
    .filter((product): product is AssetProduct => Boolean(product))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  await cache.set(PRODUCT_CACHE_KEY, JSON.stringify(products), PRODUCT_CACHE_TTL);
  return products;
}

async function listForProduct(path: string, productId: string, deps?: AssetDeps): Promise<Record<string, unknown>[]> {
  const rows = await lassoList(path, { product: productId }, deps);
  return rowsForProduct(rows, productId);
}

export async function loadProductStock(productId: string, deps?: AssetDeps): Promise<ProductStock> {
  const id = productId.trim();
  if (!/^\d+$/.test(id)) throw new UserFacingError("Pick an item.");
  if (!lassoConfigured()) return sampleStock(id);
  const [serialized, unserialized] = await Promise.all([
    listForProduct("/serialized_items/", id, deps),
    listForProduct("/unserialized_items/", id, deps),
  ]);
  return {
    manufacturerSerials: manufacturerSerials(serialized),
    unserializedUnits: unserializedUnitCount(unserialized),
  };
}

function lassoErrorMessage(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "";
  const record = body as Record<string, unknown>;
  const detail = record.detail ?? record.error;
  if (typeof detail !== "string") return "";
  const text = detail.replace(/\s+/g, " ").trim();
  if (!text || text.includes("<") || text.length > 180) return "";
  return text;
}

function sampleAssetId(epc: string): string {
  let hash = 0;
  for (const char of epc) hash = (Math.imul(hash, 33) + char.charCodeAt(0)) >>> 0;
  return String(900000 + (hash % 100000));
}

async function assertEpcFree(epc: string, deps?: AssetDeps): Promise<void> {
  const url = `${lassoBase()}/serialized_items/?asset_serial_code=${encodeURIComponent(epc)}`;
  const page = await lassoRequest(url, { method: "GET" }, deps);
  if (page.status === 429) throw new UserFacingError("Lasso is limiting requests. Wait a minute, then try again.", 429);
  if (page.status === 401 || page.status === 403) throw new UserFacingError("Lasso refused the API key.", 502);
  if (page.status < 200 || page.status >= 300) throw new UserFacingError("Lasso didn't confirm that RFID tag is free.", 502);
  if (epcConflictCount(page.body, epc) !== 0) {
    throw new UserFacingError("That RFID tag is already on an asset.", 409);
  }
}

/**
 * Creates one serialized item on nx/v1. Refuses before any network call when the flags are off.
 * With no API key this returns a sample id and does not call Lasso.
 */
export async function createSerializedAsset(
  input: AssetCreateInput,
  actor: { email: string; role?: WarehouseViewer["role"] },
  deps?: AssetDeps,
): Promise<AssetCreateResult> {
  if (!assetAddsEnabled()) throw new UserFacingError("Adding assets is turned off.", 404);
  if (!lassoWritesEnabledFor(actor)) throw new UserFacingError("This account can't add assets in Lasso.", 403);
  const body: SerializedItemBody = serializedItemBody(input);
  if (!lassoConfigured()) {
    const id = sampleAssetId(body.asset_serial_code);
    return { id, message: `Sample asset ${id}. Lasso was not called.`, demo: true };
  }
  await assertEpcFree(body.asset_serial_code, deps);
  const created = await lassoRequest(`${lassoBase()}/serialized_items`, { method: "POST", body }, deps);
  if (created.status < 200 || created.status >= 300) {
    throw new UserFacingError(lassoErrorMessage(created.body) || "Lasso did not add that asset.", 502);
  }
  const id = createdId(created.body);
  if (!id) throw new UserFacingError("Lasso did not return the new asset.", 502);
  const read = await lassoRequest(`${lassoBase()}/serialized_items/${encodeURIComponent(id)}`, { method: "GET" }, deps);
  if (read.status < 200 || read.status >= 300 || !readBackConfirms(read.body, body, id)) {
    throw new UserFacingError(`Lasso added asset ${id}, but reading it back did not confirm it.`, 502);
  }
  return { id, message: `Asset ${id} added.`, demo: false };
}
