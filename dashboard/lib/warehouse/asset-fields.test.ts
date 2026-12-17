import assert from "node:assert/strict";
import test from "node:test";
import { UserFacingError } from "../errors.ts";
import {
  ASSET_STATUS,
  ASSET_WAREHOUSE_ID,
  duplicateAssetTag,
  duplicateTagWarning,
  epcConflictCount,
  assetCreateInput,
  filterProductsByName,
  formatUnitCount,
  isAssetEpc,
  normalizeAssetEpc,
  parsePurchasePrice,
  purchaseDateUtc,
  readBackConfirms,
  serializedItemBody,
  toAssetProduct,
  unserializedUnitCount,
  untrackedLine,
} from "./asset-fields.ts";

const EPC = "E2801160600002043E8832AB";

test("an RFID EPC is 24 hex characters, normalized to uppercase", () => {
  assert.equal(normalizeAssetEpc("  e2801160600002043e8832ab "), EPC);
  assert.equal(isAssetEpc("e2801160600002043e8832ab"), true);
  assert.equal(isAssetEpc(EPC), true);
  assert.equal(isAssetEpc("e2801160600002043e8832a"), false);
  assert.equal(isAssetEpc(`${EPC}FF`), false);
  assert.equal(isAssetEpc("e2801160600002043e8832ag"), false);
  assert.equal(isAssetEpc("E280 1160600002043E8832AB"), false);
});

test("purchase date is Indianapolis midnight in UTC, and price is optional", () => {
  assert.equal(purchaseDateUtc("2026-12-14"), "2026-12-14T05:00:00.000Z");
  assert.equal(purchaseDateUtc("2026-07-15"), "2026-07-15T04:00:00.000Z");
  assert.throws(() => purchaseDateUtc("2026-02-31"), UserFacingError);
  assert.throws(() => purchaseDateUtc(""), UserFacingError);
  assert.equal(parsePurchasePrice(""), null);
  assert.equal(parsePurchasePrice("  "), null);
  assert.equal(parsePurchasePrice("1250"), 1250);
  assert.equal(parsePurchasePrice("1,250.50"), 1250.5);
  assert.equal(parsePurchasePrice("0"), 0);
  assert.throws(() => parsePurchasePrice("-1"), UserFacingError);
  assert.throws(() => parsePurchasePrice("12.345"), UserFacingError);
  assert.throws(() => parsePurchasePrice("abc"), UserFacingError);
});

test("the create body always includes disposal fields, and replacement price matches", () => {
  const priced = serializedItemBody({
    productId: "101",
    epc: "e2801160600002043e8832ab",
    assetTag: "  TAG-9 ",
    purchaseDate: "2026-12-14",
    purchasePrice: "80",
  });
  assert.equal(priced.product, 101);
  assert.equal(priced.asset_serial_code, EPC);
  assert.equal(priced.manufacturer_serial_number, "TAG-9");
  assert.equal(priced.warehouse, ASSET_WAREHOUSE_ID);
  assert.equal(priced.warehouse, 947);
  assert.equal(priced.status, ASSET_STATUS);
  assert.equal(priced.status, 1);
  assert.equal(priced.purchase_date, "2026-12-14T05:00:00.000Z");
  assert.equal(priced.purchase_price, 80);
  assert.equal(priced.replacement_price, 80);
  assert.equal(priced.notes, "");
  assert.equal(priced.po_number, null);
  assert.equal("disposal_date" in priced, true);
  assert.equal("disposal_price" in priced, true);
  assert.equal(priced.disposal_date, null);
  assert.equal(priced.disposal_price, null);
  const encoded = JSON.parse(JSON.stringify(priced)) as SerializedEcho;
  assert.equal(encoded.disposal_date, null);
  assert.equal(encoded.disposal_price, null);

  const open = serializedItemBody({
    productId: "101",
    epc: EPC,
    assetTag: "TAG-9",
    purchaseDate: "2026-12-14",
    purchasePrice: "",
  });
  assert.equal(open.purchase_price, null);
  assert.equal(open.replacement_price, null);
  assert.throws(() => serializedItemBody({ ...openInput(), assetTag: "" }), /Asset tag/);
  assert.throws(() => serializedItemBody({ ...openInput(), assetTag: "   " }), /Asset tag/);
  assert.throws(() => serializedItemBody({ ...openInput(), epc: "short" }), /24 hex/);

  const blank = serializedItemBody({ ...openInput(), assetTag: "  ", noAssetTag: true });
  assert.equal(blank.manufacturer_serial_number, "");
  assert.equal(blank.asset_serial_code, EPC);
  const fromBody = assetCreateInput({
    productId: "101",
    epc: EPC,
    assetTag: "",
    purchaseDate: "2026-12-14",
    purchasePrice: "",
    noAssetTag: true,
  });
  assert.equal(serializedItemBody(fromBody).manufacturer_serial_number, "");
  assert.equal(assetCreateInput({ assetTag: "", noAssetTag: "yes" }).noAssetTag, false);
  assert.throws(() => serializedItemBody(assetCreateInput({ ...openInput(), assetTag: "", noAssetTag: "true" })), /Asset tag/);
  assert.throws(() => serializedItemBody({ ...openInput(), assetTag: "line\nbreak", noAssetTag: true }), /Asset tag/);
  assert.equal(serializedItemBody({ ...openInput(), assetTag: " TAG-1 ", noAssetTag: true }).manufacturer_serial_number, "TAG-1");
});

type SerializedEcho = { disposal_date: null; disposal_price: null };

function openInput() {
  return {
    productId: "101",
    epc: EPC,
    assetTag: "TAG-9",
    purchaseDate: "2026-12-14",
    purchasePrice: "",
  };
}

test("only product type 1 is kept, and names filter on the client", () => {
  assert.deepEqual(toAssetProduct({ id: 5, name: "Shure SM58", product_type: 1 }), { id: "5", name: "Shure SM58" });
  assert.deepEqual(toAssetProduct({ id: "8", name: "Nested", product_type: { id: 1 } }), { id: "8", name: "Nested" });
  assert.equal(toAssetProduct({ id: 2, name: "Speaker Kit", product_type: 2 }), null);
  assert.equal(toAssetProduct({ id: 3, name: "Case Package", product_type: "3" }), null);
  assert.equal(toAssetProduct({ id: 4, name: "Road Case", product_type: 4 }), null);
  assert.equal(toAssetProduct({ id: 6, name: "", product_type: 1 }), null);
  const products = [
    { id: "1", name: "QSC K12.2" },
    { id: "2", name: "Shure SM58" },
    { id: "3", name: "Radial J48" },
  ];
  assert.deepEqual(filterProductsByName(products, ""), []);
  assert.deepEqual(filterProductsByName(products, "  shure "), [{ id: "2", name: "Shure SM58" }]);
  assert.deepEqual(filterProductsByName(products, "qsc").map((item) => item.id), ["1"]);
});

test("an EPC conflict uses count, and other serials do not count as this tag", () => {
  assert.equal(epcConflictCount({ count: 0, results: [] }, EPC), 0);
  assert.equal(epcConflictCount({ count: 1, results: [{ asset_serial_code: EPC.toLowerCase() }] }, EPC), 1);
  assert.equal(epcConflictCount({ count: 2, results: [] }, EPC), 2);
  assert.equal(epcConflictCount({ count: 800, results: [{ asset_serial_code: "OTHER-SERIAL" }] }, EPC), 0);
  assert.equal(epcConflictCount({ count: 1, results: [{ id: 4 }] }, EPC), 1);
});

test("a duplicate asset tag warns, and untracked units are a neutral count", () => {
  assert.equal(duplicateAssetTag(["A-100", "B-2"], " a-100 "), true);
  assert.equal(duplicateAssetTag(["A-100"], "A-101"), false);
  assert.equal(duplicateAssetTag(["A-100"], "  "), false);
  assert.match(duplicateTagWarning("A-100"), /already uses asset tag A-100/);
  assert.equal(unserializedUnitCount([{ quantity: 50 }, { quantity: "8" }, { qty: 0 }, { on_hand: -3 }]), 58);
  assert.equal(unserializedUnitCount([{ id: 1 }, { quantity: 2 }]), 3);
  assert.equal(formatUnitCount(36), "36");
  assert.equal(formatUnitCount(1250), "1,250");
  assert.equal(untrackedLine(58), "Also has 58 untracked units");
  assert.equal(untrackedLine(1), "Also has 1 untracked unit");
  assert.equal(untrackedLine(0), null);
  assert.equal(untrackedLine(-4), null);
  const line = untrackedLine(58);
  assert.equal(line?.toLowerCase().includes("warning"), false);
  assert.equal(line?.includes("sit next to"), false);
});

test("read-back confirms the id, EPC, asset tag, and product", () => {
  const body = serializedItemBody(openInput());
  assert.equal(readBackConfirms({
    id: 4242,
    asset_serial_code: EPC.toLowerCase(),
    manufacturer_serial_number: "TAG-9",
    product: { id: 101 },
  }, body, "4242"), true);
  assert.equal(readBackConfirms({
    id: 4242,
    asset_serial_code: EPC,
    manufacturer_serial_number: "OTHER",
    product: 101,
  }, body, "4242"), false);

  const untagged = serializedItemBody({ ...openInput(), assetTag: "", noAssetTag: true });
  assert.equal(readBackConfirms({
    id: 5,
    asset_serial_code: EPC,
    manufacturer_serial_number: "",
    product: 101,
  }, untagged, "5"), true);
  assert.equal(readBackConfirms({
    id: 5,
    asset_serial_code: EPC,
    manufacturer_serial_number: null,
    product: 101,
  }, untagged, "5"), true);
  assert.equal(readBackConfirms({
    id: 5,
    asset_serial_code: EPC,
    product: 101,
  }, untagged, "5"), true);
  assert.equal(readBackConfirms({
    id: 5,
    asset_serial_code: EPC,
    manufacturer_serial_number: "TAG",
    product: 101,
  }, untagged, "5"), false);
});
