import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { groupLineItems, type LineGroup, type LineItem } from "./orders.ts";
import { buildPullView, createSheet, pullTotals, applyScan, sheetLinesFromGroups, type SheetActor } from "./pull-sheet.ts";
import { sampleGroups, sampleLines } from "./sample.ts";
import {
  SCAN_CATALOG_KEY,
  SCAN_CATALOG_LOCK,
  SCAN_CATALOG_STALE_KEY,
  SCAN_CATALOG_TTL,
  catalogFromRows,
  hasNoScanTag,
  isScannableLine,
  sheetLinesForGroups,
  type ScanCache,
} from "./scan-catalog.ts";

const BASE = "https://fdcav.api.lasso.io/api/nx/v1";
const actor: SheetActor = { email: "nix@firstduecom.com", name: "John Nix", at: "2026-12-17T15:00:00.000Z" };

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function withKey(run: () => Promise<void>) {
  const previous = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "test-key";
  try {
    await run();
  } finally {
    restore("LASSO_API_KEY", previous);
  }
}

function item(product: string, quantity: string, productId: string): LineItem {
  return { product, quantity, productId, warehouse: "947" };
}

const PRODUCTS = [
  { id: 1, product_name: "QSC K12.2", product_type: 1, product_tags: [] },
  { id: 2, product_name: "Speaker Kit", product_type: 2, product_tags: ["rental"] },
  { id: 3, product_name: "Gaff Tape", product_type: "3", product_tags: [] },
  { id: 4, product_name: "Case Package", product_type: 4, product_tags: [] },
  { id: 5, product_name: "Priced Package", product_type: 5, product_tags: [] },
  { id: 6, product_name: "Free Pack", product_type: { id: 6 }, product_tags: [] },
  { id: 7, product_name: "Locked Case", product_type: "7", product_tags: [] },
  { id: 8, product_name: "Unlocked Case", product_type: 8, product_tags: [] },
  { id: 9, product_name: "Bulk XLR", product_type: 1, product_tags: ["cable"] },
  { id: 10, product_name: "No Scan Mic", product_type: 1, product_tags: ["no-scan"] },
  { id: 11, product_name: "No Scan Caps", product_type: 1, product_tags: [{ name: "No-Scan" }] },
  { id: 12, product_name: "No Scan Spaced", product_type: 1, product_tags: [" NO-SCAN "] },
  { id: 13, product_name: "No Scan Tag", product_type: 1, product_tags: [{ tag: "no-scan" }] },
  { id: 14, product_name: "Numeric Tags", product_type: 1, product_tags: [42, { id: 7 }] },
  { id: 16, product_name: "String Type", product_type: "1", product_tags: [{ id: 3, name: "Rental" }] },
  { id: 17, product_name: "Nested Container", product_type: { id: "8" }, product_tags: [] },
  { id: 18, product_name: "Untyped Serial", product_tags: [] },
  { id: 19, product_name: "Untyped Bulk", product_tags: ["bulk"] },
  { id: 20, product_name: "Comma Tag", product_type: 1, product_tags: "rental, no-scan" },
  { id: 22, product_name: "Tags Fallback", product_type: 1, tags: ["no-scan"] },
  { id: 23, product_name: "Nested Name", product_type: 1, product_tags: [{ tag: { name: "No-Scan" } }] },
];

const SERIALIZED = [
  { id: 501, product: 1 },
  { id: 502, product: 1 },
  { id: 503, product: 2 },
  { id: 504, product: 3 },
  { id: 505, product: 4 },
  { id: 506, product: 5 },
  { id: 507, product: 6 },
  { id: 508, product: 7 },
  { id: 509, product: 8 },
  { id: 510, product: 10 },
  { id: 511, product: { id: 11 } },
  { id: 512, product_id: "12" },
  { id: 513, product: 13 },
  { id: 514, product: 14 },
  { id: 516, product: "16" },
  { id: 517, product: 17 },
  { id: 518, product: 18 },
  { id: 520, product: 20 },
  { id: 522, product: 22 },
  { id: 523, product: 23 },
];

const GROUPS: LineGroup[] = [
  {
    id: "audio",
    name: "Audio",
    lines: [
      item("QSC K12.2", "2", "1"),
      item("QSC K12.2", "1", "1"),
      item("Speaker Kit", "100", "2"),
      item("Gaff Tape", "3", "3"),
      item("Case Package", "1", "4"),
      item("Priced Package", "1", "5"),
      item("Free Pack", "1", "6"),
      item("Locked Case", "1", "7"),
      item("Unlocked Case", "1", "8"),
      item("Bulk XLR", "10", "9"),
      item("No Scan Mic", "4", "10"),
      item("No Scan Caps", "4", "11"),
      item("No Scan Spaced", "4", "12"),
      item("No Scan Tag", "4", "13"),
      item("Numeric Tags", "2", "14"),
      item("String Type", "4", "16"),
      item("Mystery", "2", ""),
      item("Unknown Widget", "1", "999"),
    ],
  },
  {
    id: "video",
    name: "Video",
    lines: [
      item("Nested Container", "5", "17"),
      item("Untyped Serial", "6", "18"),
      item("Untyped Bulk", "7", "19"),
      item("Comma Tag", "1", "20"),
      item("Tags Fallback", "1", "22"),
      item("Nested Name", "1", "23"),
    ],
  },
  {
    id: "cases",
    name: "Cases",
    lines: [item("Road Case", "2", "4")],
  },
];

const EXPECTED = [
  ["audio", "QSC K12.2", 3],
  ["audio", "Numeric Tags", 2],
  ["audio", "String Type", 4],
  ["audio", "Mystery", 2],
  ["audio", "Unknown Widget", 1],
  ["video", "Untyped Serial", 6],
];

const SMALL_PRODUCTS = [
  { id: 1, product_name: "QSC K12.2", product_type: 1, product_tags: [] },
  { id: 2, product_name: "Speaker Kit", product_type: 2, product_tags: [] },
];
const SMALL_SERIALIZED = [
  { id: 50, product: 1 },
  { id: 51, product: 2 },
];
const SMALL_GROUPS: LineGroup[] = [
  {
    id: "g",
    name: "Audio",
    lines: [item("QSC K12.2", "2", "1"), item("Speaker Kit", "9", "2"), item("Loose", "1", "")],
  },
];

function memoryCache(locking = false): ScanCache & { writes: { key: string; ttl?: number }[] } {
  const kv = new Map<string, string>();
  const writes: { key: string; ttl?: number }[] = [];
  const cache: ScanCache & { writes: { key: string; ttl?: number }[] } = {
    writes,
    async get(key) {
      return kv.get(key) ?? null;
    },
    async set(key, value, ttlSeconds) {
      writes.push({ key, ttl: ttlSeconds });
      kv.set(key, value);
    },
    async del(key) {
      kv.delete(key);
    },
  };
  if (locking) {
    cache.setNx = async (key, value, ttlSeconds) => {
      if (kv.has(key)) return false;
      await cache.set(key, value, ttlSeconds);
      return true;
    };
  }
  return cache;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function waitFor(check: () => boolean) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("timed out waiting");
}

describe("pull and return sheets keep only scannable lines", { concurrency: false }, () => {
  test("no-scan matches names, not bare tag ids", () => {
    assert.equal(hasNoScanTag(["no-scan"]), true);
    assert.equal(hasNoScanTag(["No-Scan"]), true);
    assert.equal(hasNoScanTag([" NO-SCAN "]), true);
    assert.equal(hasNoScanTag("rental, no-scan"), true);
    assert.equal(hasNoScanTag([{ name: "No-Scan" }]), true);
    assert.equal(hasNoScanTag([{ tag: "no-scan" }]), true);
    assert.equal(hasNoScanTag([{ tag: { name: " NO-SCAN " } }]), true);
    assert.equal(hasNoScanTag([42, { id: 7 }]), false);
    assert.equal(hasNoScanTag([{ id: 3, name: "Rental" }]), false);
    assert.equal(hasNoScanTag(null), false);
  });

  test("an unknown product id stays, and a known non-scannable product does not", () => {
    const catalog = catalogFromRows(PRODUCTS, SERIALIZED);
    assert.equal(isScannableLine({ productId: "" }, catalog), true);
    assert.equal(isScannableLine({ productId: "999" }, catalog), true);
    assert.equal(isScannableLine({ productId: "1" }, catalog), true);
    assert.equal(isScannableLine({ productId: "14" }, catalog), true);
    assert.equal(isScannableLine({ productId: "18" }, catalog), true);
    for (const id of ["2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "17", "19", "20", "22", "23"]) {
      assert.equal(isScannableLine({ productId: id }, catalog), false, id);
    }
  });

  test("kits, bulk, and no-scan leave the sheet, and Need counts only what remains", async () => {
    await withKey(async () => {
      const cache = memoryCache();
      let lists = 0;
      const list = async (path: string) => {
        lists += 1;
        if (lists > 2) throw new Error("catalog should be cached");
        return path === "/products" ? PRODUCTS : SERIALIZED;
      };
      const lines = await sheetLinesForGroups(GROUPS, { cache, list });
      assert.deepEqual(
        lines.map((line) => [line.groupId, line.productName, line.needed]),
        EXPECTED,
      );
      const needed = lines.reduce((sum, line) => sum + line.needed, 0);
      const view = buildPullView(createSheet("order-1", "pull"), lines);
      const totals = pullTotals(
        view.groups.flatMap((group) => group.lines),
        { unmatched: 0, lookupErrors: 0, failedAdds: 0 },
      );
      assert.equal(totals.needed, needed);
      assert.equal(totals.pulled, 0);
      assert.equal(totals.left, needed);
      assert.equal(view.groups.some((group) => group.name === "Cases"), false);
      assert.equal(needed, 18);

      const kit = applyScan(createSheet("order-1", "return"), lines, actor, {
        ok: true,
        code: "KIT-1",
        assetId: "kit-1",
        productId: "2",
        productName: "Speaker Kit",
      });
      assert.equal(kit.effect, "unmatched");
      const counted = applyScan(createSheet("order-1", "return"), lines, actor, {
        ok: true,
        code: "FD-QSC-1",
        assetId: "asset-1",
        productId: "1",
        productName: "QSC K12.2",
      });
      assert.equal(counted.effect, "counted");
      const after = pullTotals(
        buildPullView(counted.sheet, lines).groups.flatMap((group) => group.lines),
        { unmatched: 0, lookupErrors: 0, failedAdds: 0 },
      );
      assert.equal(after.needed, 18);
      assert.equal(after.pulled, 1);
      assert.equal(after.left, 17);

      const again = await sheetLinesForGroups(GROUPS, { cache, list });
      assert.deepEqual(again, lines);
      assert.equal(lists, 2);
      assert.equal(cache.writes.find((entry) => entry.key === SCAN_CATALOG_KEY)?.ttl, SCAN_CATALOG_TTL);
    });
  });

  test("a failed lookup keeps every line and does not cache a partial catalog", async () => {
    await withKey(async () => {
      const cache = memoryCache();
      const lines = await sheetLinesForGroups(SMALL_GROUPS, {
        cache,
        list: async (path) => {
          if (path === "/serialized_items") throw new Error("429");
          return SMALL_PRODUCTS;
        },
      });
      assert.deepEqual(
        lines.map((line) => line.productId),
        ["1", "2", ""],
      );
      assert.equal(cache.writes.some((entry) => entry.key === SCAN_CATALOG_KEY), false);
    });
  });

  test("serialized rows without a product id leave the sheet unfiltered", async () => {
    await withKey(async () => {
      const cache = memoryCache();
      const lines = await sheetLinesForGroups(SMALL_GROUPS, {
        cache,
        list: async (path) => (path === "/products" ? SMALL_PRODUCTS : [{ id: 9, asset_serial_code: "ABC" }]),
      });
      assert.deepEqual(
        lines.map((line) => line.productId),
        ["1", "2", ""],
      );
      assert.equal(cache.writes.some((entry) => entry.key === SCAN_CATALOG_KEY), false);
    });
  });

  test("a successful empty serialized list drops normal products that have no assets", async () => {
    await withKey(async () => {
      const lines = await sheetLinesForGroups(SMALL_GROUPS, {
        cache: memoryCache(),
        list: async (path) => (path === "/products" ? SMALL_PRODUCTS : []),
      });
      assert.deepEqual(
        lines.map((line) => line.productName),
        ["Loose"],
      );
    });
  });

  test("a corrupt cache is ignored and fetched again", async () => {
    await withKey(async () => {
      const cache = memoryCache();
      await cache.set(SCAN_CATALOG_KEY, "not-json");
      let lists = 0;
      const lines = await sheetLinesForGroups(SMALL_GROUPS, {
        cache,
        list: async (path) => {
          lists += 1;
          return path === "/products" ? SMALL_PRODUCTS : SMALL_SERIALIZED;
        },
      });
      assert.equal(lists, 2);
      assert.equal(lines.some((line) => line.productId === "2"), false);
      assert.equal(lines.some((line) => line.productId === "1"), true);
    });
  });

  test("a cache write failure still returns the filtered lines", async () => {
    await withKey(async () => {
      const lines = await sheetLinesForGroups(SMALL_GROUPS, {
        cache: {
          async get() {
            return null;
          },
          async set() {
            throw new Error("redis down");
          },
        },
        list: async (path) => (path === "/products" ? SMALL_PRODUCTS : SMALL_SERIALIZED),
      });
      assert.deepEqual(
        lines.map((line) => line.productId),
        ["1", ""],
      );
    });
  });

  test("sample mode does not call Lasso and keeps the demo lines", async () => {
    const previous = process.env.LASSO_API_KEY;
    delete process.env.LASSO_API_KEY;
    let calls = 0;
    try {
      const groups = groupLineItems(sampleLines("sample-parkview"), sampleGroups("sample-parkview"), []);
      const lines = await sheetLinesForGroups(groups, {
        list: async () => {
          calls += 1;
          return [];
        },
      });
      assert.equal(calls, 0);
      assert.deepEqual(lines, sheetLinesFromGroups(groups));
    } finally {
      restore("LASSO_API_KEY", previous);
    }
  });

  test("one complete Lasso page is cached and the next open does not fetch", async () => {
    await withKey(async () => {
      const cache = memoryCache();
      const urls: string[] = [];
      const fetchImpl: typeof fetch = async (url) => {
        const href = String(url);
        urls.push(href);
        if (href.includes("/products?")) return json({ results: SMALL_PRODUCTS });
        if (href.includes("/serialized_items?")) return json({ results: SMALL_SERIALIZED });
        throw new Error(href);
      };
      const first = await sheetLinesForGroups(SMALL_GROUPS, { cache, fetchImpl });
      const second = await sheetLinesForGroups(SMALL_GROUPS, { cache, fetchImpl });
      assert.deepEqual(
        first.map((line) => line.productId),
        ["1", ""],
      );
      assert.deepEqual(second, first);
      assert.deepEqual(
        urls.map((url) => new URL(url).pathname),
        [`${new URL(BASE).pathname}/products`, `${new URL(BASE).pathname}/serialized_items`],
      );
      assert.equal(cache.writes.find((entry) => entry.key === SCAN_CATALOG_KEY)?.ttl, SCAN_CATALOG_TTL);
      assert.equal(cache.writes.some((entry) => entry.key === SCAN_CATALOG_STALE_KEY), true);
    });
  });

  test("an expired scan catalog is served while the reload runs in the background", async () => {
    await withKey(async () => {
      const cache = memoryCache();
      let lists = 0;
      const list = async (path: string) => {
        lists += 1;
        if (path === "/products") return SMALL_PRODUCTS;
        if (path === "/serialized_items") return SMALL_SERIALIZED;
        return [];
      };
      const pending: Array<() => Promise<void>> = [];
      const first = await sheetLinesForGroups(SMALL_GROUPS, { cache, list });
      await cache.del?.(SCAN_CATALOG_KEY);
      const stale = await sheetLinesForGroups(SMALL_GROUPS, {
        cache,
        list,
        defer: (work) => pending.push(work),
      });
      assert.equal(lists, 2);
      assert.deepEqual(stale, first);
      assert.equal(pending.length, 1);
      await pending[0]!();
      assert.equal(lists, 4);
    });
  });

  test("a cut-off Lasso list does not filter the sheet", async () => {
    await withKey(async () => {
      const cache = memoryCache();
      const urls: string[] = [];
      const fetchImpl: typeof fetch = async (url) => {
        urls.push(String(url));
        return json({
          count: 500,
          results: [{ id: 2, product_name: "Speaker Kit", product_type: 2, product_tags: [] }],
        });
      };
      const lines = await sheetLinesForGroups(SMALL_GROUPS, { cache, fetchImpl, pageLimit: 1 });
      assert.deepEqual(
        lines.map((line) => line.productId),
        ["1", "2", ""],
      );
      assert.equal(urls.length, 1);
      assert.equal(urls[0]?.includes("/products?"), true);
      assert.equal(cache.writes.some((entry) => entry.key === SCAN_CATALOG_KEY), false);
    });
  });

  test("a locked catalog keeps every line instead of starting a second crawl", async () => {
    await withKey(async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const cache = memoryCache(true);
      let lists = 0;
      const list = async (path: string) => {
        lists += 1;
        if (path === "/serialized_items") await gate;
        return path === "/products" ? SMALL_PRODUCTS : SMALL_SERIALIZED;
      };
      const first = sheetLinesForGroups(SMALL_GROUPS, { cache, list, sleep: async () => undefined });
      await waitFor(() => lists >= 2);
      const second = await sheetLinesForGroups(SMALL_GROUPS, { cache, list, sleep: async () => undefined });
      assert.deepEqual(
        second.map((line) => line.productId),
        ["1", "2", ""],
      );
      assert.equal(lists, 2);
      assert.equal(await cache.get(SCAN_CATALOG_LOCK), "1");
      release();
      const done = await first;
      assert.deepEqual(
        done.map((line) => line.productId),
        ["1", ""],
      );
      assert.equal(await cache.get(SCAN_CATALOG_LOCK), null);
    });
  });

  test("a waiting caller uses the catalog once the locked fetch finishes", async () => {
    await withKey(async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const cache = memoryCache(true);
      let lists = 0;
      let released = false;
      const list = async (path: string) => {
        lists += 1;
        if (path === "/serialized_items") await gate;
        return path === "/products" ? SMALL_PRODUCTS : SMALL_SERIALIZED;
      };
      const sleep = () =>
        new Promise<void>((resolve) => {
          if (!released) {
            released = true;
            release();
          }
          setTimeout(resolve, 20);
        });
      const first = sheetLinesForGroups(SMALL_GROUPS, { cache, list, sleep });
      await waitFor(() => lists >= 2);
      const second = await sheetLinesForGroups(SMALL_GROUPS, { cache, list, sleep });
      const done = await first;
      assert.equal(lists, 2);
      assert.deepEqual(
        second.map((line) => line.productId),
        ["1", ""],
      );
      assert.deepEqual(done, second);
    });
  });
});
