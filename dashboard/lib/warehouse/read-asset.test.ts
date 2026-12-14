import assert from "node:assert/strict";
import test from "node:test";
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
