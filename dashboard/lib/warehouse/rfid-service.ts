import { randomUUID } from "crypto";
import { UserFacingError } from "../errors";
import { store } from "../store";
import { appendChange, loadChanges, markUndone, type RfidChange } from "./changelog";
import { lassoBase, lassoConfigured, lassoList, lassoRequest, lassoWritesEnabledFor, serialField } from "./lasso";
import {
  assessAsset,
  assetIdFrom,
  assetView,
  describeProduct,
  isEpc,
  matchRecords,
  normalizeEpc,
  productIdFrom,
  serialFrom,
  manufacturerSerialFromRecords,
  mismatchedFields,
  savedFieldsFrom,
  saveMismatchMessage,
  convertedMessage,
  undoPayload,
  withProduct,
  conversionPayload,
  type AssetView,
  type LookupReady,
  type LookupStop,
  type SavedFields,
} from "./rfid";
import { cachedProductById } from "./jobs";
import { itemFacts, listenCodeFor, matchingAssetTags, preferFacts, type ItemOrder } from "./item-facts";
import { collectLookupMatches, loadLookupIndex, matchKindFor, LOOKUP_MATCH_LIMIT, type LookupDeps } from "./item-lookup";
import { displayStatus } from "./identify";
import { findSampleAssets, findSampleByAssetTag, sampleAssets, sampleLookup, sampleTagTaken } from "./sample";
import { scheduleRfidSheetLog, sheetLogFromChange } from "./sheet-log";

export type Actor = { email: string; name: string };

function serialMatches(record: Record<string, unknown>, code: string): boolean {
  const serial = serialFrom(record).toLowerCase();
  if (!serial) return false;
  return serial === code.trim().toLowerCase();
}

async function liveMatches(code: string, deps?: LookupDeps): Promise<Record<string, unknown>[]> {
  const rows = await lassoList("/serialized_items", { asset_serial_code: code.trim() }, deps);
  const records = rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row));
  const matched = records.filter((row) => serialMatches(row, code));
  if (matched.length > 0) return matched;
  const unlabeled = records.filter((row) => !serialFrom(row));
  if (unlabeled.length > 0 && unlabeled.length === records.length) return unlabeled;
  return [];
}

const PRODUCT_TTL = 600;

function asProduct(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function catalogProduct(id: string): Promise<Record<string, unknown> | null> {
  if (!/^\d+$/.test(id)) return null;
  const key = `warehouse:lasso:product:v1:${id}`;
  const cached = await store.get(key);
  if (cached) {
    try {
      const parsed = asProduct(JSON.parse(cached));
      if (parsed) return parsed;
    } catch {
      // Fetch again.
    }
  }
  const fromCatalog = await cachedProductById(id);
  if (fromCatalog) {
    await store.set(key, JSON.stringify(fromCatalog), PRODUCT_TTL);
    return fromCatalog;
  }
  const listRaw = await store.get("warehouse:lasso:products");
  if (listRaw) {
    try {
      const list = JSON.parse(listRaw) as unknown;
      if (Array.isArray(list)) {
        const found = list.map(asProduct).find((row) => row && (productIdFrom(row) === id || String(row.id) === id));
        if (found) {
          await store.set(key, JSON.stringify(found), PRODUCT_TTL);
          return found;
        }
      }
    } catch {
      // The older list cache is optional.
    }
  }
  try {
    const page = await lassoRequest(`${lassoBase()}/products/${encodeURIComponent(id)}`, { method: "GET" });
    if (page.status < 200 || page.status >= 300) return null;
    const record = matchRecords(page.body)[0] ?? asProduct(page.body);
    if (!record) return null;
    await store.set(key, JSON.stringify(record), PRODUCT_TTL);
    return record;
  } catch {
    return null;
  }
}

async function namedAsset(
  listRecord: Record<string, unknown>,
  detail: unknown,
  catalogPrefetch?: Promise<Record<string, unknown> | null>,
): Promise<AssetView | null> {
  const source = asProduct(detail) ?? listRecord;
  const view = assetView(source) ?? assetView(listRecord);
  if (!view) return null;
  let identity = describeProduct(source, null);
  if (identity.unresolved && identity.productId) {
    const catalog = catalogPrefetch && identity.productId === productIdFrom(listRecord)
      ? await catalogPrefetch
      : await catalogProduct(identity.productId);
    if (catalog) identity = describeProduct(source, catalog);
  }
  return withProduct(view, identity);
}

/** Detail and product name lookups do not depend on each other once the list row is known. */
async function resolveNamedAsset(
  record: Record<string, unknown>,
  deps?: LookupDeps,
  detail?: unknown | null,
): Promise<{ view: AssetView | null; detail: unknown | null }> {
  const preliminary = assetView(record);
  if (!preliminary) return { view: null, detail: detail ?? null };
  const productId = preliminary.productId;
  const catalogPrefetch = preliminary.unresolved && productId ? catalogProduct(productId) : Promise.resolve(null);
  const resolvedDetail = detail === undefined ? readDetail(preliminary.id, deps) : Promise.resolve(detail);
  const [resolved, catalog] = await Promise.all([resolvedDetail, catalogPrefetch]);
  const view = (await namedAsset(record, resolved, Promise.resolve(catalog))) ?? preliminary;
  return { view, detail: resolved };
}

export async function lookupBarcode(code: string): Promise<LookupStop | LookupReady> {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 80 || /[\r\n]/.test(trimmed)) {
    return { ok: false, tone: "error", message: "Enter a barcode, or scan one." };
  }
  if (!lassoConfigured()) {
    return sampleLookup(trimmed);
  }
  const matches = await liveMatches(trimmed);
  if (matches.length === 0) return { ok: false, tone: "error", message: "No asset uses that barcode." };
  if (matches.length > 1) {
    return { ok: false, tone: "duplicate", message: "More than one asset uses that barcode. Stop and check it in Lasso." };
  }
  const record = matches[0];
  const preliminary = assetView(record);
  if (!preliminary) return { ok: false, tone: "error", message: "That asset record is missing an id." };
  const resolved = await resolveNamedAsset(record);
  const view = resolved.view ?? preliminary;
  return assessAsset(view, manufacturerSerialFromRecords([resolved.detail, record]), trimmed);
}

export type PullIdentity =
  | { ok: true; assetId: string; productId: string; productName: string; serial: string }
  | { ok: false; message: string };

/**
 * Resolve a barcode or RFID tag to a serialized item and its product.
 * Unlike RFID conversion, an already-converted 24-character serial is a normal pull scan.
 */
export async function identifyForPull(code: string): Promise<PullIdentity> {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 80 || /[\r\n]/.test(trimmed)) {
    return { ok: false, message: "That scan could not be read." };
  }
  const miss = (message: string): PullIdentity => {
    if (isEpc(trimmed) && message === "No asset uses that barcode.") return { ok: false, message: "No asset uses that tag." };
    return { ok: false, message };
  };
  if (!lassoConfigured()) {
    const matches = findSampleAssets(trimmed);
    if (matches.length === 0) return miss("No asset uses that barcode.");
    if (matches.length > 1) return { ok: false, message: "More than one asset uses that barcode. Stop and check it in Lasso." };
    const view = assetView(matches[0]);
    if (!view) return { ok: false, message: "That asset record is missing an id." };
    return { ok: true, assetId: view.id, productId: view.productId, productName: view.productName, serial: view.serial || trimmed };
  }
  const matches = await liveMatches(trimmed);
  if (matches.length === 0) return miss("No asset uses that barcode.");
  if (matches.length > 1) {
    return { ok: false, message: "More than one asset uses that barcode. Stop and check it in Lasso." };
  }
  const record = matches[0];
  const preliminary = assetView(record);
  if (!preliminary) return { ok: false, message: "That asset record is missing an id." };
  if (!preliminary.unresolved) {
    return { ok: true, assetId: preliminary.id, productId: preliminary.productId, productName: preliminary.productName, serial: preliminary.serial || trimmed };
  }
  const named = await namedAsset(record, null);
  if (named && !named.unresolved) {
    return { ok: true, assetId: named.id, productId: named.productId, productName: named.productName, serial: named.serial || trimmed };
  }
  const resolved = await resolveNamedAsset(record);
  const view = resolved.view ?? preliminary;
  return { ok: true, assetId: view.id, productId: view.productId, productName: view.productName, serial: view.serial || trimmed };
}

export type ReadItem = {
  id: string;
  productName: string;
  productDetail: string;
  serial: string;
  assetTag: string;
  status: string;
  warehouse: string;
  orders: ItemOrder[];
  listenCode: string;
};

export type AssetRead =
  | { ok: true; item: ReadItem }
  | { ok: false; unknown: boolean; message: string };

/**
 * Read one serialized item for identification and find.
 * Same asset_serial_code GET as a pull scan. Does not apply conversion rules,
 * so an RFID serial that is already converted still comes back.
 * matchTag also tries manufacturer_serial_number, and only keeps an exact match.
 * Item lookup uses lookupSerializedItems instead.
 */
export async function readSerializedItem(code: string, options?: { matchTag?: boolean }): Promise<AssetRead> {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 80 || /[\r\n]/.test(trimmed)) {
    return { ok: false, unknown: false, message: "Enter a barcode, or scan one." };
  }
  const miss = (message: string): AssetRead => {
    if (isEpc(trimmed) && message === "No asset uses that barcode.") {
      return { ok: false, unknown: true, message: "No asset uses that tag." };
    }
    return { ok: false, unknown: true, message };
  };
  const matches = await readMatches(trimmed, options?.matchTag === true);
  if (matches.length === 0) return miss("No asset uses that barcode.");
  if (matches.length > 1) {
    return { ok: false, unknown: false, message: "More than one asset uses that barcode. Stop and check it in Lasso." };
  }
  const record = matches[0];
  if (!record) return { ok: false, unknown: false, message: "That asset record is missing an id." };
  const item = await presentRead(record, trimmed);
  if (!item) return { ok: false, unknown: false, message: "That asset record is missing an id." };
  return { ok: true, item };
}

export type LookupCard = {
  item: ReadItem;
  matched: string;
};

export type ItemLookupResult =
  | { ok: true; matches: LookupCard[]; total: number }
  | { ok: false; unknown: boolean; message: string };

/**
 * Item lookup. GET only.
 * Current barcode or RFID comes from asset_serial_code.
 * Manufacturer serial, including an old barcode stored in that field, comes from
 * a short-lived cached page of serialized items. Find and identify do not call this.
 */
export async function lookupSerializedItems(code: string, deps?: LookupDeps): Promise<ItemLookupResult> {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 80 || /[\r\n]/.test(trimmed)) {
    return { ok: false, unknown: false, message: "Enter a barcode, or scan one." };
  }
  const records = lassoConfigured() ? await lookupRecords(trimmed, deps) : sampleAssets();
  const hits = collectLookupMatches(records, trimmed);
  if (hits.length === 0) return { ok: false, unknown: true, message: "Nothing matches that code." };
  const chosen = hits.slice(0, LOOKUP_MATCH_LIMIT);
  const byId = new Map(records.flatMap((record) => {
    const id = assetIdFrom(record);
    return id ? [[id, record] as const] : [];
  }));
  const matches = (await mapPool(chosen, 4, async (hit) => {
    const record = byId.get(hit.id);
    if (!record) return null;
    const detail = await readDetail(hit.id, deps);
    const source = withDetail(record, detail);
    const fresh = matchKindFor(source, trimmed);
    if (!fresh) return null;
    const item = await presentRead(record, trimmed, deps, detail);
    if (!item) return null;
    return { item, matched: fresh.label };
  })).filter((match): match is LookupCard => Boolean(match));
  if (matches.length === 0) return { ok: false, unknown: true, message: "Nothing matches that code." };
  return { ok: true, matches, total: hits.length };
}

async function lookupRecords(code: string, deps?: LookupDeps): Promise<Record<string, unknown>[]> {
  const byId = new Map<string, Record<string, unknown>>();
  const livePromise = liveMatches(code, deps);
  const indexPromise = loadLookupIndex(deps).then(
    (rows) => ({ ok: true as const, rows }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  for (const row of await livePromise) {
    const id = assetIdFrom(row);
    if (!id || !matchKindFor(row, code)) continue;
    byId.set(id, row);
  }
  const index = await indexPromise;
  if (!index.ok) {
    if (byId.size === 0) throw index.error;
    return [...byId.values()];
  }
  for (const row of index.rows) {
    if (byId.has(row.id)) continue;
    const stub: Record<string, unknown> = {
      id: row.id,
      asset_serial_code: row.asset_serial_code,
      manufacturer_serial_number: row.manufacturer_serial_number,
    };
    if (!matchKindFor(stub, code)) continue;
    byId.set(row.id, stub);
  }
  return [...byId.values()];
}

async function readDetail(id: string, deps?: LookupDeps): Promise<unknown | null> {
  if (!lassoConfigured()) return null;
  try {
    const page = await lassoRequest(`${lassoBase()}/serialized_items/${encodeURIComponent(id)}`, { method: "GET" }, deps);
    if (page.status >= 200 && page.status < 300) {
      const rows = matchRecords(page.body);
      return rows[0] ?? page.body;
    }
  } catch {
    return null;
  }
  return null;
}

function withDetail(record: Record<string, unknown>, detail: unknown): Record<string, unknown> {
  const row = asProduct(detail);
  if (!row) return record;
  return { ...record, ...row };
}

async function presentRead(
  record: Record<string, unknown>,
  scanned: string,
  deps?: LookupDeps,
  detail?: unknown | null,
): Promise<ReadItem | null> {
  const preliminary = assetView(record);
  if (!preliminary) return null;
  const resolvedAsset = await resolveNamedAsset(record, deps, detail);
  const resolved = resolvedAsset.detail;
  const view = resolvedAsset.view ?? preliminary;
  const detailRecord = asProduct(resolved);
  const facts = preferFacts(detailRecord ? itemFacts(detailRecord) : itemFacts({}), itemFacts(record));
  const serial = view.serial || scanned;
  return {
    id: view.id,
    productName: view.productName,
    productDetail: view.productDetail,
    serial,
    assetTag: facts.assetTag,
    status: displayStatus(view.status),
    warehouse: facts.warehouse,
    orders: facts.orders,
    listenCode: listenCodeFor(serial, scanned),
  };
}

async function mapPool<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await run(items[index] as T);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}

async function readMatches(code: string, matchTag: boolean): Promise<Record<string, unknown>[]> {
  if (!lassoConfigured()) {
    const rows = findSampleAssets(code);
    if (rows.length > 0 || !matchTag) return rows;
    return findSampleByAssetTag(code);
  }
  const serialMatches = await liveMatches(code);
  if (serialMatches.length > 0 || !matchTag) return serialMatches;
  const rows = await lassoList("/serialized_items", { manufacturer_serial_number: code }, { pageLimit: 1 });
  return matchingAssetTags(rows, code);
}

export async function checkTag(epc: string, assetId: string): Promise<LookupStop | { ok: true; epc: string }> {
  const compact = epc.trim();
  if (!isEpc(compact)) {
    return { ok: false, tone: "error", message: "That tag should be 24 hex characters, 0-9 and A-F." };
  }
  const normalized = normalizeEpc(compact);
  if (!lassoConfigured()) {
    if (sampleTagTaken(normalized, assetId) || sampleTagTaken(compact, assetId)) {
      return { ok: false, tone: "duplicate", message: "Another asset already uses that RFID code." };
    }
    return { ok: true, epc: normalized };
  }
  const matches = await liveMatches(normalized);
  const others = matches.filter((row) => String(row.id ?? "") !== assetId);
  if (others.length > 0) {
    return { ok: false, tone: "duplicate", message: "Another asset already uses that RFID code." };
  }
  return { ok: true, epc: normalized };
}

function changeFrom(
  actor: Actor,
  ready: LookupReady,
  epc: string,
  payload: { method: "PATCH"; url: string; body: Record<string, string | null> },
  flags: { dryRun: boolean; lassoWrite: boolean; serialConfirmed: boolean | null },
): RfidChange {
  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    actorEmail: actor.email,
    actorName: actor.name,
    assetId: ready.asset.id,
    productName: ready.asset.productName,
    action: "convert",
    dryRun: flags.dryRun,
    lassoWrite: flags.lassoWrite,
    serialConfirmed: flags.serialConfirmed,
    stencilKnown: true,
    stencilSource: "api",
    before: {
      assetSerialCode: ready.asset.serial,
      manufacturerSerialNumber: ready.manufacturerSerial,
    },
    after: { assetSerialCode: epc, manufacturerSerialNumber: ready.plan.manufacturerSerialNumber },
    payload,
  };
}

async function readSaved(id: string): Promise<SavedFields> {
  const page = await lassoRequest(`${lassoBase()}/serialized_items/${encodeURIComponent(id)}`, { method: "GET" });
  if (page.status < 200 || page.status >= 300) {
    throw new UserFacingError("The tag was sent, but Lasso didn't return the asset to check it.", 502);
  }
  const record = matchRecords(page.body)[0];
  if (!record) throw new UserFacingError("The tag was sent, but the asset check came back empty.", 502);
  return savedFieldsFrom(record, serialField());
}

export async function applyConversion(input: { assetId: string; barcode: string; epc: string; actor: Actor }): Promise<
  | {
      ok: true;
      dryRun: boolean;
      serialConfirmed: boolean | null;
      payload: RfidChange["payload"];
      proposedManufacturerSerial: string;
      changeId: string;
      message: string;
    }
  | LookupStop
> {
  const ready = await lookupBarcode(input.barcode);
  if (!ready.ok) return ready;
  if (ready.asset.id !== input.assetId) {
    return { ok: false, tone: "error", message: "That barcode does not match the asset on this screen. Scan it again." };
  }
  const tag = await checkTag(input.epc, ready.asset.id);
  if (!tag.ok) return tag;
  const payload = conversionPayload(ready.asset.id, ready.plan.manufacturerSerialNumber, tag.epc);
  const allowWrite = lassoConfigured() && lassoWritesEnabledFor(input.actor);
  if (allowWrite) {
    const wrote = await lassoRequest(payload.url, { method: "PATCH", body: payload.body });
    if (wrote.status < 200 || wrote.status >= 300) {
      return { ok: false, tone: "error", message: "Lasso did not accept the update. Nothing else was sent." };
    }
    const saved = await readSaved(ready.asset.id);
    const missed = mismatchedFields(
      { assetSerialCode: tag.epc, manufacturerSerialNumber: ready.plan.manufacturerSerialNumber },
      saved,
    );
    const serialConfirmed = !missed.includes("asset serial code");
    const change = changeFrom(input.actor, ready, tag.epc, payload, {
      dryRun: false,
      lassoWrite: true,
      serialConfirmed,
    });
    await appendChange(change);
    scheduleRfidSheetLog(sheetLogFromChange(change, missed.length ? saveMismatchMessage(missed) : ""));
    if (missed.length) {
      return { ok: false, tone: "error", message: saveMismatchMessage(missed) };
    }
    return {
      ok: true,
      dryRun: false,
      serialConfirmed,
      payload,
      proposedManufacturerSerial: ready.plan.manufacturerSerialNumber,
      changeId: change.id,
      message: convertedMessage(ready.asset.serial),
    };
  }
  const change = changeFrom(input.actor, ready, tag.epc, payload, { dryRun: true, lassoWrite: false, serialConfirmed: null });
  await appendChange(change);
  scheduleRfidSheetLog(
    sheetLogFromChange(change, lassoConfigured() ? "Dry run. Nothing was sent to Lasso." : "Sample data. Lasso was not contacted."),
  );
  return {
    ok: true,
    dryRun: true,
    serialConfirmed: null,
    payload,
    proposedManufacturerSerial: ready.plan.manufacturerSerialNumber,
    changeId: change.id,
    message: lassoConfigured()
      ? "Dry run. Nothing was sent to Lasso."
      : "Sample data. Lasso was not contacted.",
  };
}

export async function undoChange(id: string, actor: Actor): Promise<
  | { ok: true; dryRun: boolean; message: string; payload: RfidChange["payload"] }
  | (LookupStop & { payload?: RfidChange["payload"] })
> {
  const list = await loadChanges();
  const change = list.find((item) => item.id === id);
  if (!change || change.action !== "convert") return { ok: false, tone: "error", message: "That change is not in the log." };
  if (change.undone) return { ok: false, tone: "error", message: "That change was already undone." };
  const payload = undoPayload(change.assetId, change.before);
  const canWrite = change.lassoWrite && lassoConfigured() && lassoWritesEnabledFor(actor);
  if (change.lassoWrite && !canWrite) {
    return {
      ok: false,
      tone: "error",
      message: "Writes are off, so the old serial was not restored in Lasso.",
      payload,
    };
  }
  let serialConfirmed: boolean | null = null;
  if (canWrite) {
    const wrote = await lassoRequest(payload.url, { method: "PATCH", body: payload.body });
    if (wrote.status < 200 || wrote.status >= 300) {
      return { ok: false, tone: "error", message: "Lasso did not restore the old serial." };
    }
    const saved = await readSaved(change.assetId);
    const missed = mismatchedFields(
      {
        assetSerialCode: change.before.assetSerialCode,
        manufacturerSerialNumber: "manufacturerSerialNumber" in change.before ? change.before.manufacturerSerialNumber ?? null : undefined,
      },
      saved,
    );
    serialConfirmed = !missed.includes("asset serial code");
    if (missed.length) {
      return { ok: false, tone: "error", message: saveMismatchMessage(missed) };
    }
  }
  await markUndone(change.id);
  const undoRecord: RfidChange = {
    id: randomUUID(),
    at: new Date().toISOString(),
    actorEmail: actor.email,
    actorName: actor.name,
    assetId: change.assetId,
    productName: change.productName,
    action: "undo",
    dryRun: !canWrite,
    lassoWrite: canWrite,
    serialConfirmed,
    stencilKnown: change.stencilKnown,
    stencilSource: change.stencilSource,
    before: change.after,
    after: change.before,
    payload,
    undoOf: change.id,
  };
  await appendChange(undoRecord);
  scheduleRfidSheetLog(sheetLogFromChange(undoRecord, `Undo of ${change.id}.`));
  return {
    ok: true,
    dryRun: !canWrite,
    payload,
    message: canWrite ? "Old serial restored." : "Undone in the log. Lasso was not changed.",
  };
}
