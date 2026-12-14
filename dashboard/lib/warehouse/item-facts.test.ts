import assert from "node:assert/strict";
import test from "node:test";
import { itemFacts, listenCodeFor, matchingAssetTags, preferFacts, warehouseLabel } from "./item-facts.ts";

test("order and warehouse come only from fields on the item", () => {
  const facts = itemFacts({
    manufacturer_serial_number: "H-1",
    warehouse: 947,
    order_id: 4502,
    next_order: { id: 12, name: "Gala" },
  });
  assert.equal(facts.assetTag, "H-1");
  assert.equal(facts.warehouse, "947");
  assert.deepEqual(facts.orders, [
    { when: "current", label: "Order 4502" },
    { when: "next", label: "Gala (12)" },
  ]);

  const named = itemFacts({
    warehouse: { name: "Main shop" },
    order: { id: 9, event_name: "Summit" },
  });
  assert.equal(named.warehouse, "Main shop");
  assert.deepEqual(named.orders, [{ when: "current", label: "Summit (9)" }]);

  const flag = itemFacts({ on_order: true });
  assert.deepEqual(flag.orders, [{ when: "current", label: "On an order" }]);

  const bare = itemFacts({ status: "Available", manufacturer_serial_number: null });
  assert.equal(bare.assetTag, "");
  assert.equal(bare.warehouse, "");
  assert.deepEqual(bare.orders, []);
  assert.equal(warehouseLabel({ warehouse_name: "Dock", warehouse: 1 }), "Dock");
});

test("a detail record fills blanks left by the list row", () => {
  const merged = preferFacts(
    itemFacts({ warehouse_name: "Dock" }),
    itemFacts({ manufacturer_serial_number: "H-1", order_id: 3 }),
  );
  assert.equal(merged.assetTag, "H-1");
  assert.equal(merged.warehouse, "Dock");
  assert.deepEqual(merged.orders, [{ when: "current", label: "Order 3" }]);
});

test("the wand listens for the RFID serial when the scan was an asset tag", () => {
  assert.equal(listenCodeFor("e280116060000209a1b2c3d4", "H-1"), "E280116060000209A1B2C3D4");
  assert.equal(listenCodeFor("FD-QSC-1001", "E280116060000209A1B2C3D4"), "E280116060000209A1B2C3D4");
  assert.equal(listenCodeFor("FD-QSC-1001", "H-1"), "FD-QSC-1001");
});

test("an asset-tag page is used only when every returned row matches", () => {
  const hit = { manufacturer_serial_number: "TAG-1", id: 1 };
  const other = { manufacturer_serial_number: "NOPE", id: 2 };
  assert.equal(matchingAssetTags([hit, { ...hit, id: 2 }], "tag-1").length, 2);
  assert.equal(matchingAssetTags([other], "TAG-1").length, 0);

  const full = Array.from({ length: 100 }, () => other);
  full[0] = hit;
  assert.equal(matchingAssetTags(full, "TAG-1").length, 0);

  const all = Array.from({ length: 100 }, (_, index) => ({ ...hit, id: index }));
  assert.equal(matchingAssetTags(all, "TAG-1").length, 100);
  assert.equal(matchingAssetTags([], "TAG-1").length, 0);
});
