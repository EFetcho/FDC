import assert from "node:assert/strict";
import test from "node:test";
import { store } from "../store.ts";
import { clearProductCache } from "./jobs.ts";
import { readSerializedItem } from "./rfid-service.ts";

async function withoutLasso<T>(run: () => Promise<T>): Promise<T> {
  const previous = process.env.LASSO_API_KEY;
  delete process.env.LASSO_API_KEY;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.LASSO_API_KEY;
    else process.env.LASSO_API_KEY = previous;
  }
}

test("an RFID serial and an out asset still read, with the order id when the item has one", async () => {
  await withoutLasso(async () => {
    const converted = await readSerializedItem("E280116060000209A1B2C3D4");
    assert.equal(converted.ok, true);
    if (!converted.ok) return;
    assert.equal(converted.item.productName, "Show Workbox");
    assert.equal(converted.item.listenCode, "E280116060000209A1B2C3D4");
    assert.deepEqual(converted.item.orders, []);

    const out = await readSerializedItem("FD-OUT-9");
    assert.equal(out.ok, true);
    if (!out.ok) return;
    assert.equal(out.item.status, "Out");
    assert.equal(out.item.productName, "Shure ULXD");
    assert.deepEqual(out.item.orders, [{ when: "current", label: "Order 4401" }]);
    assert.equal(out.item.warehouse, "");
  });
});

test("an asset tag matches only when that lookup is asked for", async () => {
  await withoutLasso(async () => {
    const missed = await readSerializedItem("Epson Mini PJs");
    assert.equal(missed.ok, false);
    if (!missed.ok) assert.equal(missed.unknown, true);

    const found = await readSerializedItem("Epson Mini PJs", { matchTag: true });
    assert.equal(found.ok, true);
    if (!found.ok) return;
    assert.equal(found.item.serial, "FD-EPSON-2002");
    assert.equal(found.item.assetTag, "Epson Mini PJs");
    assert.equal(found.item.listenCode, "FD-EPSON-2002");
    assert.equal(found.item.productName, "Epson L690U");
  });
});

test("detail and product lookups for one scan overlap", async () => {
  const previous = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "test-key";
  let active = 0;
  let maxActive = 0;
  const fetchImpl: typeof fetch = async (url) => {
    const href = String(url);
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 40));
    active -= 1;
    if (href.includes("/serialized_items?")) {
      return new Response(JSON.stringify({ results: [{ id: 9, asset_serial_code: "E280116060000209A1B2C3D4", product: 44 }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (href.includes("/serialized_items/9")) {
      return new Response(JSON.stringify({ id: 9, asset_serial_code: "E280116060000209A1B2C3D4", product: 44 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (href.includes("/products/44")) {
      return new Response(JSON.stringify({ id: 44, name: "Show Workbox" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
  };
  const original = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    await clearProductCache();
    await store.del("warehouse:lasso:product:v1:44");
    const found = await readSerializedItem("E280116060000209A1B2C3D4");
    assert.equal(found.ok, true);
    if (found.ok) assert.equal(found.item.productName, "Show Workbox");
    assert.ok(maxActive > 1);
  } finally {
    globalThis.fetch = original;
    if (previous === undefined) delete process.env.LASSO_API_KEY;
    else process.env.LASSO_API_KEY = previous;
  }
});

test("a tag that is not in the sample set is unknown", async () => {
  await withoutLasso(async () => {
    const missed = await readSerializedItem("E280116060000209A1B2C3D9");
    assert.equal(missed.ok, false);
    if (!missed.ok) {
      assert.equal(missed.unknown, true);
      assert.equal(missed.message, "No asset uses that tag.");
    }
  });
});
