import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { UserFacingError } from "../errors.ts";
import { lassoBase, lassoRequest } from "./lasso.ts";
import {
  SAMPLE_ASSET_PRODUCTS,
  assetAddsEnabled,
  assetAddsVisible,
  createSerializedAsset,
  loadAssetProducts,
  loadProductStock,
} from "./asset-adds.ts";

const EPC = "E2801160600002043E8832AB";
const OWNER = "fetcho@firstduecom.com";
const NIX = "nix@firstduecom.com";
const OCHOA = "ochoa@firstduecom.com";
const CREW = "alex.ruiz@fdcav.com";
const BASE = "https://fdcav.api.lasso.io/api/nx/v1";

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function saveEnv() {
  return {
    writes: process.env.LASSO_WRITES_ENABLED,
    adds: process.env.LASSO_ASSET_ADDS_ENABLED,
    key: process.env.LASSO_API_KEY,
    owners: process.env.CRM_ADMIN_EMAILS,
  };
}

function resetEnv(saved: ReturnType<typeof saveEnv>) {
  restore("LASSO_WRITES_ENABLED", saved.writes);
  restore("LASSO_ASSET_ADDS_ENABLED", saved.adds);
  restore("LASSO_API_KEY", saved.key);
  restore("CRM_ADMIN_EMAILS", saved.owners);
}

function enableWrites() {
  process.env.LASSO_WRITES_ENABLED = "true";
  process.env.LASSO_ASSET_ADDS_ENABLED = "true";
  process.env.CRM_ADMIN_EMAILS = OWNER;
}

describe("asset adds stay off the wire until both flags are on", { concurrency: false }, () => {
  test("flags default off, and a create does not call Lasso", async () => {
    const saved = saveEnv();
    delete process.env.LASSO_WRITES_ENABLED;
    delete process.env.LASSO_ASSET_ADDS_ENABLED;
    process.env.LASSO_API_KEY = "test-key";
    process.env.CRM_ADMIN_EMAILS = OWNER;
    let called = false;
    const fetchImpl: typeof fetch = async () => {
      called = true;
      throw new Error("Lasso was called");
    };
    try {
      assert.equal(assetAddsEnabled(), false);
      assert.equal(assetAddsVisible({ email: OWNER, role: "ADMIN" }), false);
      await assert.rejects(
        () => createSerializedAsset(input(), { email: OWNER, role: "ADMIN" }, { fetchImpl }),
        (error: unknown) => error instanceof UserFacingError && error.status === 404,
      );
      await assert.rejects(
        () => createSerializedAsset({ ...input(), assetTag: "", noAssetTag: true }, { email: OWNER, role: "ADMIN" }, { fetchImpl }),
        (error: unknown) => error instanceof UserFacingError && error.status === 404,
      );
      assert.equal(called, false);

      process.env.LASSO_WRITES_ENABLED = "true";
      assert.equal(assetAddsEnabled(), false);
      process.env.LASSO_WRITES_ENABLED = "false";
      process.env.LASSO_ASSET_ADDS_ENABLED = "true";
      assert.equal(assetAddsEnabled(), false);
      process.env.LASSO_ASSET_ADDS_ENABLED = "yes";
      process.env.LASSO_WRITES_ENABLED = "1";
      assert.equal(assetAddsEnabled(), true);
      delete process.env.LASSO_WRITES_ENABLED;
      await assert.rejects(
        () => lassoRequest(`${BASE}/serialized_items`, { method: "POST", body: { notes: "" } }, { fetchImpl }),
        /turned off/,
      );
      assert.equal(called, false);
    } finally {
      resetEnv(saved);
    }
  });

  test("a warehouse account without write permission cannot create", async () => {
    const saved = saveEnv();
    enableWrites();
    process.env.LASSO_API_KEY = "test-key";
    let called = false;
    const fetchImpl: typeof fetch = async () => {
      called = true;
      throw new Error("Lasso was called");
    };
    try {
      assert.equal(assetAddsVisible({ email: CREW, role: "WAREHOUSE" }), false);
      assert.equal(assetAddsVisible({ email: NIX, role: "WAREHOUSE" }), true);
      assert.equal(assetAddsVisible({ email: OCHOA, role: "WAREHOUSE" }), true);
      assert.equal(assetAddsVisible({ email: OWNER, role: "ADMIN" }), true);
      await assert.rejects(
        () => createSerializedAsset(input(), { email: CREW, role: "WAREHOUSE" }, { fetchImpl }),
        (error: unknown) => error instanceof UserFacingError && error.status === 403,
      );
      assert.equal(called, false);
    } finally {
      resetEnv(saved);
    }
  });

  test("without an API key the create is a sample and does not fetch", async () => {
    const saved = saveEnv();
    enableWrites();
    delete process.env.LASSO_API_KEY;
    let called = false;
    const fetchImpl: typeof fetch = async () => {
      called = true;
      throw new Error("Lasso was called");
    };
    try {
      const products = await loadAssetProducts({ fetchImpl });
      assert.deepEqual(products, SAMPLE_ASSET_PRODUCTS);
      const stock = await loadProductStock("102", { fetchImpl });
      assert.equal(stock.unserializedUnits, 58);
      assert.deepEqual(await loadProductStock("101", { fetchImpl }), {
        manufacturerSerials: ["A-100"],
        unserializedUnits: 0,
      });
      const created = await createSerializedAsset(input(), { email: OWNER, role: "ADMIN" }, { fetchImpl });
      assert.equal(created.demo, true);
      assert.match(created.id, /^\d+$/);
      assert.match(created.message, new RegExp(`Sample asset ${created.id}`));
      assert.match(created.message, /Lasso was not called/);
      assert.equal(called, false);
    } finally {
      resetEnv(saved);
    }
  });
});

describe("asset catalog and create use a mocked nx/v1 client", { concurrency: false }, () => {
  test("products load with limit 500, follow next, drop non-items, and cache", async () => {
    const saved = saveEnv();
    process.env.LASSO_API_KEY = "test-key";
    const urls: string[] = [];
    const cache = memoryCache();
    const second = `${BASE}/products?limit=500&offset=500`;
    const fetchImpl: typeof fetch = async (url) => {
      const href = String(url);
      urls.push(href);
      if (href === `${BASE}/products?limit=500`) {
        return json({
          next: second,
          results: [
            { id: 5, name: "Shure SM58", product_type: "1" },
            { id: 2, name: "Speaker Kit", product_type: 2 },
            { id: 4, name: "Road Case", product_type: 4 },
            { id: 9, name: "", product_type: 1 },
          ],
        });
      }
      if (href === second) {
        return json({
          next: null,
          results: [
            { id: 1, name: "QSC K12.2", product_type: 1 },
            { id: 3, name: "Case Package", product_type: 3 },
          ],
        });
      }
      throw new Error(`unexpected ${href}`);
    };
    try {
      const first = await loadAssetProducts({ fetchImpl, cache });
      assert.deepEqual(first, [
        { id: "1", name: "QSC K12.2" },
        { id: "5", name: "Shure SM58" },
      ]);
      assert.equal(urls[0]?.includes("limit=500"), true);
      assert.equal(urls[0]?.includes("product_type"), false);
      assert.equal(urls[0]?.includes("search"), false);
      assert.equal(urls[1], second);
      const again = await loadAssetProducts({ fetchImpl, cache });
      assert.deepEqual(again, first);
      assert.equal(urls.length, 2);
      assert.equal(lassoBase(), BASE);
    } finally {
      resetEnv(saved);
    }
  });

  test("stock for one product sums untracked units and lists asset tags", async () => {
    const saved = saveEnv();
    process.env.LASSO_API_KEY = "test-key";
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (url) => {
      const href = String(url);
      urls.push(href);
      if (href.includes("/serialized_items/")) {
        return json({
          count: 2,
          results: [
            { id: 1, product: 101, manufacturer_serial_number: "A-100", asset_serial_code: "AAA" },
            { id: 2, product: 101, manufacturer_serial_number: "a-100", asset_serial_code: "BBB" },
            { id: 3, product: 999, manufacturer_serial_number: "OTHER", asset_serial_code: "CCC" },
          ],
        });
      }
      if (href.includes("/unserialized_items/")) {
        return json({
          count: 2,
          results: [
            { id: 8, product: 101, quantity: 50 },
            { id: 9, product: 101, quantity: 8 },
            { id: 10, product: 999, quantity: 4 },
          ],
        });
      }
      throw new Error(`unexpected ${href}`);
    };
    try {
      const stock = await loadProductStock("101", { fetchImpl });
      assert.deepEqual(stock.manufacturerSerials, ["A-100"]);
      assert.equal(stock.unserializedUnits, 58);
      assert.equal(urls.every((url) => url.startsWith(BASE)), true);
      assert.equal(urls.some((url) => url.includes("/serialized_items/") && url.includes("product=101")), true);
      assert.equal(urls.some((url) => url.includes("/unserialized_items/") && url.includes("product=101")), true);
    } finally {
      resetEnv(saved);
    }
  });

  test("create checks the EPC, posts the nx body, and shows the id from the read-back", async () => {
    const saved = saveEnv();
    enableWrites();
    process.env.LASSO_API_KEY = "test-key";
    const calls: { url: string; method: string; body: unknown; key: string }[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const href = String(url);
      const headers = init?.headers as Record<string, string>;
      const body = init?.body ? JSON.parse(String(init.body)) as unknown : null;
      calls.push({ url: href, method: init?.method ?? "GET", body, key: headers["LASSO-APIKEY"] ?? "" });
      if (href.includes("asset_serial_code=")) return json({ count: 0, results: [] });
      if ((init?.method ?? "GET") === "POST") return json({ id: 4242 }, 201);
      return json({
        id: 4242,
        product: 101,
        asset_serial_code: EPC,
        manufacturer_serial_number: "TAG-9",
        warehouse: 947,
        status: 1,
        purchase_date: "2026-12-14T05:00:00.000Z",
        purchase_price: null,
        replacement_price: null,
        disposal_date: null,
        disposal_price: null,
        notes: "",
        po_number: null,
      });
    };
    try {
      const created = await createSerializedAsset(input(), { email: OWNER, role: "ADMIN" }, { fetchImpl });
      assert.equal(created.demo, false);
      assert.equal(created.id, "4242");
      assert.equal(created.message, "Asset 4242 added.");
      assert.deepEqual(calls.map((call) => call.method), ["GET", "POST", "GET"]);
      assert.equal(calls[0]?.url, `${BASE}/serialized_items/?asset_serial_code=${EPC}`);
      assert.equal(calls[1]?.url, `${BASE}/serialized_items`);
      assert.equal(calls[2]?.url, `${BASE}/serialized_items/4242`);
      assert.equal(calls.every((call) => call.key === "test-key"), true);
      assert.equal(calls[1]?.url.includes("/api/v1/"), false);
      const posted = calls[1]?.body as Record<string, unknown>;
      assert.equal(posted.product, 101);
      assert.equal(posted.asset_serial_code, EPC);
      assert.equal(posted.manufacturer_serial_number, "TAG-9");
      assert.equal(posted.warehouse, 947);
      assert.equal(posted.status, 1);
      assert.equal(posted.purchase_date, "2026-12-14T05:00:00.000Z");
      assert.equal(posted.purchase_price, null);
      assert.equal(posted.replacement_price, null);
      assert.equal(posted.disposal_date, null);
      assert.equal(posted.disposal_price, null);
      assert.equal(posted.notes, "");
      assert.equal(posted.po_number, null);
      assert.equal("disposal_date" in posted, true);
      assert.equal("disposal_price" in posted, true);
    } finally {
      resetEnv(saved);
    }
  });

  test("a taken EPC or a bad read-back does not report success", async () => {
    const saved = saveEnv();
    enableWrites();
    process.env.LASSO_API_KEY = "test-key";
    let posts = 0;
    const fetchImpl: typeof fetch = async (url, init) => {
      const href = String(url);
      if (href.includes("asset_serial_code=")) {
        return json({ count: 1, results: [{ id: 7, asset_serial_code: EPC }] });
      }
      if ((init?.method ?? "GET") === "POST") {
        posts += 1;
        return json({ id: 77 }, 201);
      }
      return json({
        id: 77,
        product: 101,
        asset_serial_code: "NOT-THE-TAG",
        manufacturer_serial_number: "TAG-9",
      });
    };
    try {
      await assert.rejects(
        () => createSerializedAsset(input(), { email: OWNER, role: "ADMIN" }, { fetchImpl }),
        (error: unknown) => error instanceof UserFacingError && error.status === 409,
      );
      assert.equal(posts, 0);

      const fetchMismatch: typeof fetch = async (url, init) => {
        const href = String(url);
        if (href.includes("asset_serial_code=")) return json({ count: 0, results: [] });
        if ((init?.method ?? "GET") === "POST") {
          posts += 1;
          return json({ id: 77 }, 201);
        }
        return json({ id: 77, product: 101, asset_serial_code: "NOT-THE-TAG", manufacturer_serial_number: "TAG-9" });
      };
      await assert.rejects(
        () => createSerializedAsset(input(), { email: OWNER, role: "ADMIN" }, { fetchImpl: fetchMismatch }),
        /reading it back did not confirm/,
      );
      assert.equal(posts, 1);
    } finally {
      resetEnv(saved);
    }
  });

  test("rapid-fire posts a blank manufacturer serial and still refuses a blank tag without that flag", async () => {
    const saved = saveEnv();
    enableWrites();
    process.env.LASSO_API_KEY = "test-key";
    const calls: { method: string; body: unknown }[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const href = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) as unknown : null;
      calls.push({ method: init?.method ?? "GET", body });
      if (href.includes("asset_serial_code=")) return json({ count: 0, results: [] });
      if ((init?.method ?? "GET") === "POST") return json({ id: 88 }, 201);
      return json({
        id: 88,
        product: 101,
        asset_serial_code: EPC,
        manufacturer_serial_number: "",
      });
    };
    try {
      await assert.rejects(
        () => createSerializedAsset({ ...input(), assetTag: "  " }, { email: OWNER, role: "ADMIN" }, { fetchImpl }),
        /Asset tag/,
      );
      assert.equal(calls.length, 0);
      await assert.rejects(
        () => createSerializedAsset({ ...input(), assetTag: "bad\ntag", noAssetTag: true }, { email: OWNER, role: "ADMIN" }, { fetchImpl }),
        /Asset tag/,
      );
      assert.equal(calls.length, 0);

      const created = await createSerializedAsset(
        { ...input(), assetTag: "", purchasePrice: "12.50", noAssetTag: true },
        { email: OWNER, role: "ADMIN" },
        { fetchImpl },
      );
      assert.equal(created.demo, false);
      assert.equal(created.id, "88");
      const posted = calls.find((call) => call.method === "POST")?.body as Record<string, unknown>;
      assert.equal(posted.manufacturer_serial_number, "");
      assert.equal(posted.asset_serial_code, EPC);
      assert.equal(posted.purchase_price, 12.5);
      assert.equal(posted.replacement_price, 12.5);
      assert.equal(posted.product, 101);
    } finally {
      resetEnv(saved);
    }
  });
});

function input() {
  return {
    productId: "101",
    epc: "e2801160600002043e8832ab",
    assetTag: "TAG-9",
    purchaseDate: "2026-12-14",
    purchasePrice: "",
  };
}

function memoryCache() {
  const kv = new Map<string, string>();
  return {
    async get(key: string) {
      return kv.get(key) ?? null;
    },
    async set(key: string, value: string) {
      kv.set(key, value);
    },
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
