import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { UserFacingError } from "../errors.ts";
import { lassoBase } from "./lasso.ts";
import { readSerializedItem, lookupSerializedItems } from "./rfid-service.ts";
import {
  LOOKUP_INDEX_TTL_SECONDS,
  collectLookupMatches,
  fetchSerializedPages,
  loadLookupIndex,
  type LookupCache,
} from "./item-lookup.ts";

const BASE = "https://fdcav.api.lasso.io/api/nx/v1";
const EPC = "E280116060000209A1B2C3D4";

const rows = [
  { id: "1", asset_serial_code: "FD-QSC-1001", manufacturer_serial_number: "Epson Mini PJs" },
  { id: "2", asset_serial_code: EPC, manufacturer_serial_number: null },
  { id: "3", asset_serial_code: "E280116060000209A1B2C3D6", manufacturer_serial_number: "012345   Old tag 77" },
  { id: "4", asset_serial_code: "FD-OTHER", manufacturer_serial_number: "77 spare tag" },
  { id: "5", asset_serial_code: "FD-EXACT", manufacturer_serial_number: "TAG-1" },
  { id: "6", asset_serial_code: "FD-1", manufacturer_serial_number: "FD-1 already here" },
];

function labels(code: string) {
  return collectLookupMatches(rows, code).map((hit) => ({ id: hit.id, label: hit.label }));
}

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function withoutLasso<T>(run: () => Promise<T>): Promise<T> {
  const previous = process.env.LASSO_API_KEY;
  delete process.env.LASSO_API_KEY;
  try {
    return await run();
  } finally {
    restore("LASSO_API_KEY", previous);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function memoryCache(): LookupCache & { sets: { key: string; ttl?: number }[] } {
  const kv = new Map<string, { value: string; exp?: number }>();
  const sets: { key: string; ttl?: number }[] = [];
  const cache: LookupCache & { sets: { key: string; ttl?: number }[] } = {
    sets,
    async get(key) {
      const entry = kv.get(key);
      if (!entry) return null;
      if (entry.exp && entry.exp <= Date.now()) return null;
      return entry.value;
    },
    async set(key, value, ttlSeconds) {
      sets.push({ key, ttl: ttlSeconds });
      kv.set(key, { value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined });
    },
    async del(key) {
      kv.delete(key);
    },
    async setNx(key, value, ttlSeconds) {
      if (await cache.get(key)) return false;
      await cache.set(key, value, ttlSeconds);
      return true;
    },
  };
  return cache;
}

test("exact barcode, exact RFID, and exact manufacturer serial", () => {
  assert.deepEqual(labels("FD-QSC-1001"), [{ id: "1", label: "Matched barcode" }]);
  assert.deepEqual(labels(EPC.toLowerCase()), [{ id: "2", label: "Matched RFID tag" }]);
  assert.deepEqual(labels("TAG-1"), [{ id: "5", label: "Matched Mfr Serial Number" }]);
  assert.deepEqual(labels("  012345   Old tag 77  "), [{ id: "3", label: "Matched Mfr Serial Number" }]);
  assert.deepEqual(labels("FD-1"), [{ id: "6", label: "Matched barcode" }]);
});

test("the first word of a manufacturer serial is the old barcode", () => {
  assert.deepEqual(labels("012345"), [{ id: "3", label: "Matched old barcode in Mfr Serial Number" }]);
  assert.deepEqual(labels("77"), [
    { id: "4", label: "Matched old barcode in Mfr Serial Number" },
    { id: "3", label: "Matched a word in Mfr Serial Number" },
  ]);
});

test("a whole word inside the manufacturer serial matches, and a fragment does not", () => {
  assert.deepEqual(labels("old"), [{ id: "3", label: "Matched a word in Mfr Serial Number" }]);
  assert.deepEqual(labels("tag"), [
    { id: "3", label: "Matched a word in Mfr Serial Number" },
    { id: "4", label: "Matched a word in Mfr Serial Number" },
  ]);
  assert.deepEqual(labels("01234"), []);
  assert.deepEqual(labels("tag77"), []);
  assert.deepEqual(labels("spare tag"), []);
});

test("manufacturer and serial matches trim and ignore case", () => {
  assert.deepEqual(labels("  tag-1  "), [{ id: "5", label: "Matched Mfr Serial Number" }]);
  assert.deepEqual(labels("  012345 "), [{ id: "3", label: "Matched old barcode in Mfr Serial Number" }]);
  assert.deepEqual(labels("  OLD "), [{ id: "3", label: "Matched a word in Mfr Serial Number" }]);
  assert.deepEqual(labels(`  ${EPC.toLowerCase()}  `), [{ id: "2", label: "Matched RFID tag" }]);
  assert.deepEqual(labels("  fd-qsc-1001 "), [{ id: "1", label: "Matched barcode" }]);
  assert.deepEqual(collectLookupMatches(rows, "   "), []);
});

test("no manufacturer serial and an unknown code match nothing", () => {
  assert.deepEqual(labels("missing"), []);
  assert.deepEqual(collectLookupMatches([{ id: "9", asset_serial_code: "FD-BARE" }], "anything"), []);
});

test("several items can match one code", () => {
  const hits = labels("77");
  assert.equal(hits.length, 2);
  assert.deepEqual(hits.map((hit) => hit.id), ["4", "3"]);
});

describe("item lookup reads", { concurrency: false }, () => {
test("sample lookup finds the old barcode and leaves the exact find path alone", async () => {
  await withoutLasso(async () => {
    const missed = await readSerializedItem("012345", { matchTag: true });
    assert.equal(missed.ok, false);
    if (!missed.ok) assert.equal(missed.unknown, true);

    const found = await lookupSerializedItems("  012345 ");
    assert.equal(found.ok, true);
    if (!found.ok) return;
    assert.equal(found.matches.length, 1);
    assert.equal(found.matches[0]?.matched, "Matched old barcode in Mfr Serial Number");
    assert.equal(found.matches[0]?.item.productName, "Converted wedge");
    assert.equal(found.matches[0]?.item.assetTag, "012345 Old tag 77");
    assert.equal(found.matches[0]?.item.serial, "E280116060000209A1B2C3D6");
    assert.equal(found.matches[0]?.item.warehouse, "Main shop");
    assert.equal(found.matches[0]?.item.status, "Available");

    const tag = await lookupSerializedItems("  epson mini pjs ");
    assert.equal(tag.ok, true);
    if (!tag.ok) return;
    assert.equal(tag.matches[0]?.matched, "Matched Mfr Serial Number");
    assert.equal(tag.matches[0]?.item.productName, "Epson L690U");

    const barcode = await lookupSerializedItems("fd-qsc-1001");
    assert.equal(barcode.ok, true);
    if (!barcode.ok) return;
    assert.equal(barcode.matches[0]?.matched, "Matched barcode");

    const rfid = await lookupSerializedItems(EPC.toLowerCase());
    assert.equal(rfid.ok, true);
    if (!rfid.ok) return;
    assert.equal(rfid.matches[0]?.matched, "Matched RFID tag");
    assert.equal(rfid.matches[0]?.item.productName, "Show Workbox");

    const many = await lookupSerializedItems("77");
    assert.equal(many.ok, true);
    if (!many.ok) return;
    assert.deepEqual(
      many.matches.map((match) => [match.item.id, match.matched]),
      [
        ["sample-converted-b", "Matched old barcode in Mfr Serial Number"],
        ["sample-converted", "Matched a word in Mfr Serial Number"],
      ],
    );

    const dups = await lookupSerializedItems("FD-DUP");
    assert.equal(dups.ok, true);
    if (!dups.ok) return;
    assert.equal(dups.matches.length, 2);
    assert.equal(dups.matches.every((match) => match.matched === "Matched barcode"), true);

    const blocked = await readSerializedItem("FD-DUP");
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.unknown, false);
      assert.equal(blocked.message, "More than one asset uses that barcode. Stop and check it in Lasso.");
    }

    const none = await lookupSerializedItems("no-such-thing");
    assert.equal(none.ok, false);
    if (!none.ok) {
      assert.equal(none.unknown, true);
      assert.equal(none.message, "Nothing matches that code.");
    }
  });
});

test("manufacturer serial search pages the list once and then uses the short cache", async () => {
  const previous = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "test-key";
  const urls: string[] = [];
  const converted = {
    id: 42,
    product_name: "Converted wedge",
    asset_serial_code: "E280116060000209A1B2C3D6",
    manufacturer_serial_number: "012345 Old tag 77",
    status: "Available",
    warehouse_name: "Dock",
  };
  const other = {
    id: 43,
    product_name: "Speaker",
    asset_serial_code: "FD-SPK",
    manufacturer_serial_number: "Other",
    status: "Available",
  };
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/serialized_items/42")) return json(converted);
    if (parsed.searchParams.get("asset_serial_code")) return json({ count: 0, results: [] });
    if (parsed.searchParams.get("page") === "2") return json({ count: 2, results: [other] });
    if (parsed.pathname.endsWith("/serialized_items")) return json({ count: 2, results: [converted] });
    throw new Error(`unexpected ${url}`);
  };
  const cache = memoryCache();
  try {
    assert.equal(lassoBase(), BASE);
    const found = await lookupSerializedItems("012345", { fetchImpl, cache, sleep: async () => undefined });
    assert.equal(found.ok, true);
    if (!found.ok) return;
    assert.equal(found.matches.length, 1);
    assert.equal(found.matches[0]?.matched, "Matched old barcode in Mfr Serial Number");
    assert.equal(found.matches[0]?.item.productName, "Converted wedge");
    assert.equal(found.matches[0]?.item.warehouse, "Dock");
    assert.equal(urls.some((url) => url.includes("manufacturer_serial_number")), false);
    assert.equal(urls.some((url) => url.includes("__icontains") || url.includes("search=")), false);
    const lists = urls.filter((url) => url.includes("/serialized_items?") && !url.includes("asset_serial_code"));
    assert.deepEqual(lists, [
      `${BASE}/serialized_items?page_size=100`,
      `${BASE}/serialized_items?page_size=100&page=2`,
    ]);
    assert.equal(cache.sets.some((entry) => entry.key.endsWith(":v1") && entry.ttl === LOOKUP_INDEX_TTL_SECONDS), true);

    const again = await lookupSerializedItems("old", { fetchImpl, cache, sleep: async () => undefined });
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(again.matches[0]?.matched, "Matched a word in Mfr Serial Number");
    const listsAfter = urls.filter((url) => url.includes("/serialized_items?") && !url.includes("asset_serial_code"));
    assert.equal(listsAfter.length, 2);
  } finally {
    restore("LASSO_API_KEY", previous);
  }
});

test("a capped serialized-item page is not cached as the whole catalog", async () => {
  const previous = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "test-key";
  const fetchImpl: typeof fetch = async () => json({ count: 500, results: [{ id: 1, asset_serial_code: "FD-1" }] });
  try {
    await assert.rejects(
      () => fetchSerializedPages({ fetchImpl, pageLimit: 1, sleep: async () => undefined }),
      (error: unknown) => error instanceof UserFacingError && /too long to search/.test(error.message),
    );
  } finally {
    restore("LASSO_API_KEY", previous);
  }
});

test("the index cache serves a second read without another list", async () => {
  const previous = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "test-key";
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    return json({ count: 1, results: [{ id: 7, asset_serial_code: "FD-7", manufacturer_serial_number: "H-7" }] });
  };
  const cache = memoryCache();
  try {
    const first = await loadLookupIndex({ fetchImpl, cache, sleep: async () => undefined });
    const second = await loadLookupIndex({ fetchImpl, cache, sleep: async () => undefined });
    assert.equal(calls, 1);
    assert.deepEqual(second, first);
    assert.equal(first[0]?.manufacturer_serial_number, "H-7");
  } finally {
    restore("LASSO_API_KEY", previous);
  }
});

test("an expired item list is served while the reload runs in the background", async () => {
  const previous = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "test-key";
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    return json({ count: 1, results: [{ id: 7, asset_serial_code: "FD-7", manufacturer_serial_number: "H-7" }] });
  };
  const cache = memoryCache();
  const pending: Array<() => Promise<void>> = [];
  try {
    const first = await loadLookupIndex({ fetchImpl, cache, sleep: async () => undefined });
    await cache.del?.("warehouse:lasso:serialized-lookup:v1");
    const stale = await loadLookupIndex({
      fetchImpl,
      cache,
      sleep: async () => undefined,
      defer: (work) => pending.push(work),
    });
    assert.equal(calls, 1);
    assert.deepEqual(stale, first);
    assert.equal(pending.length, 1);
    await pending[0]!();
    assert.equal(calls, 2);
  } finally {
    restore("LASSO_API_KEY", previous);
  }
});
});
