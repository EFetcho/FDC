import { after } from "next/server";
import { UserFacingError } from "../errors";
import { store } from "../store";
import {
  lassoBase,
  lassoRequest,
  nextListRequest,
  safeLassoUrl,
} from "./lasso";
import {
  assetIdFrom,
  isEpc,
  manufacturerSerialFrom,
  matchRecords,
  serialFrom,
} from "./rfid";

/**
 * How Item lookup decides that a serialized item is the one that was typed or scanned.
 * Current `asset_serial_code` wins over a manufacturer-serial hit on the same row.
 */
export type MatchKind = "rfid" | "barcode" | "mfr" | "old-barcode" | "mfr-word";

export type IndexRow = {
  id: string;
  asset_serial_code: string;
  manufacturer_serial_number: string | null;
};

export type LookupCache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del?(key: string): Promise<void>;
  setNx?(key: string, value: string, ttlSeconds: number): Promise<boolean>;
};

export type LookupDeps = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  cache?: LookupCache;
  pageLimit?: number;
  defer?: (work: () => Promise<void>) => void;
};

export const LOOKUP_INDEX_TTL_SECONDS = 120;
/** Last good item list, kept so a scan does not wait when the short cache expires. */
export const LOOKUP_INDEX_STALE_TTL_SECONDS = 60 * 60 * 24;
export const LOOKUP_MATCH_LIMIT = 30;

const PAGE_SIZE = 100;
const MAX_PAGES = 250;
const CHUNK_SIZE = 500;
const META_KEY = "warehouse:lasso:serialized-lookup:v1";
const META_STALE_KEY = "warehouse:lasso:serialized-lookup:stale:v1";
const CHUNK_PREFIX = "warehouse:lasso:serialized-lookup:v1:chunk:";
const LOCK_KEY = "warehouse:lasso:serialized-lookup:lock";
let refreshingIndex = false;

const KIND_ORDER: Record<MatchKind, number> = {
  rfid: 0,
  barcode: 1,
  mfr: 2,
  "old-barcode": 3,
  "mfr-word": 4,
};

type IndexMeta = { chunks: number; total: number; fetchedAt: string };

/**
 * Lasso's exact `manufacturer_serial_number` query is not a search.
 * `matchingAssetTags` already drops a full page when every row is not an exact hit,
 * which is what the API returns when it ignores that parameter.
 * Nothing in this client sends a contains or `search` lookup, and an unauthenticated
 * GET of `/serialized_items` is blocked by the load balancer, so a partial filter
 * cannot be treated as supported. Item lookup pages the list and caches it briefly.
 */
export function matchLabel(kind: MatchKind): string {
  switch (kind) {
    case "rfid":
      return "Matched RFID tag";
    case "barcode":
      return "Matched barcode";
    case "mfr":
      return "Matched Mfr Serial Number";
    case "old-barcode":
      return "Matched old barcode in Mfr Serial Number";
    case "mfr-word":
      return "Matched a word in Mfr Serial Number";
  }
}

export function serialMatchKind(serial: string, code: string): MatchKind | null {
  const needle = code.trim().toLowerCase();
  const value = serial.trim().toLowerCase();
  if (!needle || !value || value !== needle) return null;
  return isEpc(serial) ? "rfid" : "barcode";
}

/**
 * Whole manufacturer serial, then the first word (the old barcode a conversion prepends),
 * then any later whole word. Matching trims and ignores case. A piece of a word does not count.
 */
export function manufacturerMatchKind(value: string | null, code: string): MatchKind | null {
  const needle = code.trim().toLowerCase();
  if (!needle || value == null) return null;
  const text = value.trim();
  if (!text) return null;
  if (text.toLowerCase() === needle) return "mfr";
  const parts = text.split(/\s+/).map((part) => part.toLowerCase());
  if (parts[0] === needle) return "old-barcode";
  if (parts.includes(needle)) return "mfr-word";
  return null;
}

export function matchKindFor(record: Record<string, unknown>, code: string): { kind: MatchKind; label: string } | null {
  const kind = serialMatchKind(serialFrom(record), code) ?? manufacturerMatchKind(manufacturerSerialFrom(record), code);
  if (!kind) return null;
  return { kind, label: matchLabel(kind) };
}

export type LookupHit = { id: string; kind: MatchKind; label: string };

/** One hit per id. A current barcode or RFID tag outranks a manufacturer-serial hit. */
export function collectLookupMatches(records: Record<string, unknown>[], code: string): LookupHit[] {
  const hits: LookupHit[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    const id = assetIdFrom(record);
    const match = matchKindFor(record, code);
    if (!id || !match || seen.has(id)) continue;
    seen.add(id);
    hits.push({ id, kind: match.kind, label: match.label });
  }
  hits.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  return hits;
}

export function toLookupIndexRow(record: Record<string, unknown>): IndexRow | null {
  const id = assetIdFrom(record);
  if (!id) return null;
  return {
    id,
    asset_serial_code: serialFrom(record),
    manufacturer_serial_number: manufacturerSerialFrom(record),
  };
}

function chunkKey(index: number): string {
  return `${CHUNK_PREFIX}${index}`;
}

function parseMeta(raw: string | null): IndexMeta | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const row = parsed as Record<string, unknown>;
    if (!Number.isInteger(row.chunks) || Number(row.chunks) < 0) return null;
    if (!Number.isInteger(row.total) || Number(row.total) < 0) return null;
    if (typeof row.fetchedAt !== "string") return null;
    return { chunks: Number(row.chunks), total: Number(row.total), fetchedAt: row.fetchedAt };
  } catch {
    return null;
  }
}

function parseRows(raw: string): IndexRow[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const rows: IndexRow[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
      const row = entry as Record<string, unknown>;
      if (typeof row.id !== "string" || !row.id) return null;
      if (typeof row.asset_serial_code !== "string") return null;
      const mfr = row.manufacturer_serial_number;
      if (mfr !== null && typeof mfr !== "string") return null;
      rows.push({ id: row.id, asset_serial_code: row.asset_serial_code, manufacturer_serial_number: mfr });
    }
    return rows;
  } catch {
    return null;
  }
}

async function readIndexFromMeta(cache: LookupCache, meta: IndexMeta): Promise<IndexRow[] | null> {
  if (meta.chunks === 0) return meta.total === 0 ? [] : null;
  const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, index) => cache.get(chunkKey(index))));
  const rows: IndexRow[] = [];
  for (const part of parts) {
    if (!part) return null;
    const parsed = parseRows(part);
    if (!parsed) return null;
    rows.push(...parsed);
  }
  if (rows.length !== meta.total) return null;
  return rows;
}

async function readIndex(cache: LookupCache, stale = false): Promise<IndexRow[] | null> {
  const meta = parseMeta(await cache.get(stale ? META_STALE_KEY : META_KEY));
  if (!meta) return null;
  return readIndexFromMeta(cache, meta);
}

async function writeIndex(cache: LookupCache, rows: IndexRow[]): Promise<void> {
  const previous = parseMeta(await cache.get(META_STALE_KEY)) ?? parseMeta(await cache.get(META_KEY));
  const chunks: IndexRow[][] = [];
  for (let index = 0; index < rows.length; index += CHUNK_SIZE) chunks.push(rows.slice(index, index + CHUNK_SIZE));
  const meta = JSON.stringify({ chunks: chunks.length, total: rows.length, fetchedAt: new Date().toISOString() } satisfies IndexMeta);
  await Promise.all(chunks.map((chunk, index) => cache.set(chunkKey(index), JSON.stringify(chunk), LOOKUP_INDEX_STALE_TTL_SECONDS)));
  await cache.set(META_KEY, meta, LOOKUP_INDEX_TTL_SECONDS);
  await cache.set(META_STALE_KEY, meta, LOOKUP_INDEX_STALE_TTL_SECONDS);
  if (previous && previous.chunks > chunks.length && cache.del) {
    await Promise.all(
      Array.from({ length: previous.chunks - chunks.length }, (_, index) => cache.del?.(chunkKey(chunks.length + index)) ?? Promise.resolve()),
    );
  }
}

function deferIndexRefresh(deps: LookupDeps | undefined, work: () => Promise<void>): void {
  if (deps?.defer) {
    deps.defer(work);
    return;
  }
  const safe = () =>
    work().catch((error) => {
      console.error("Item list refresh failed", error instanceof Error ? error.message : error);
    });
  try {
    after(safe);
  } catch {
    void safe();
  }
}

async function rebuildIndex(deps: LookupDeps | undefined, cache: LookupCache): Promise<IndexRow[]> {
  const records = await fetchSerializedPages(deps);
  const rows = records.map(toLookupIndexRow).filter((row): row is IndexRow => Boolean(row));
  await writeIndex(cache, rows);
  return rows;
}

function scheduleIndexRefresh(deps: LookupDeps | undefined, cache: LookupCache): void {
  if (refreshingIndex) return;
  refreshingIndex = true;
  deferIndexRefresh(deps, async () => {
    try {
      if (cache.setNx) {
        const locked = await cache.setNx(LOCK_KEY, "1", 90);
        if (!locked) return;
      }
      try {
        await rebuildIndex(deps, cache);
      } finally {
        if (cache.del) await cache.del(LOCK_KEY);
      }
    } finally {
      refreshingIndex = false;
    }
  });
}

/**
 * Every serialized item, GET only, with no manufacturer-serial filter.
 * Stops when Lasso has no further page. A catalog past the page cap is an error,
 * so a short cache is not filled with a partial list.
 */
export async function fetchSerializedPages(deps?: LookupDeps): Promise<Record<string, unknown>[]> {
  const base = lassoBase();
  const first = new URL(`${base}/serialized_items`);
  first.searchParams.set("page_size", String(PAGE_SIZE));
  const rows: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let url = first.toString();
  const limit = deps?.pageLimit ?? MAX_PAGES;
  for (let page = 1; page <= limit; page += 1) {
    if (seen.has(url)) return rows;
    seen.add(url);
    const result = await lassoRequest(url, { method: "GET" }, deps);
    if (result.status === 429) throw new UserFacingError("Lasso is limiting requests. Wait a minute, then try again.", 429);
    if (result.status === 401 || result.status === 403) throw new UserFacingError("Lasso refused the API key.", 502);
    if (result.status < 200 || result.status >= 300) {
      throw new UserFacingError("Lasso didn't return the asset list. Try again in a minute.", 502);
    }
    const batch = matchRecords(result.body);
    rows.push(...batch);
    const next = nextListRequest(result.body, rows.length, page);
    if (!next) return rows;
    if (page === limit) {
      throw new UserFacingError("The asset list is too long to search right now. Try the RFID tag or current barcode.", 503);
    }
    if (next.url) {
      const safe = safeLassoUrl(next.url, base);
      if (!safe) return rows;
      url = safe;
      continue;
    }
    const paged = new URL(first);
    paged.searchParams.set("page", String(next.page));
    url = paged.toString();
  }
  return rows;
}

/** Slim index of serialized items. Fresh cache is instant; an expired list is served while it reloads. */
export async function loadLookupIndex(deps?: LookupDeps): Promise<IndexRow[]> {
  const cache = deps?.cache ?? store;
  const cached = await readIndex(cache);
  if (cached) return cached;
  const stale = await readIndex(cache, true);
  if (stale) {
    scheduleIndexRefresh(deps, cache);
    return stale;
  }
  const sleep = deps?.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let locked = false;
  if (cache.setNx) {
    locked = await cache.setNx(LOCK_KEY, "1", 90);
    if (!locked) {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        await sleep(250);
        const ready = (await readIndex(cache)) ?? (await readIndex(cache, true));
        if (ready) return ready;
      }
    }
  }
  try {
    return await rebuildIndex(deps, cache);
  } finally {
    if (locked && cache.del) await cache.del(LOCK_KEY);
  }
}
