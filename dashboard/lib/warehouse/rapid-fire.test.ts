import assert from "node:assert/strict";
import test from "node:test";
import { UserFacingError } from "../errors.ts";
import { assetCreateInput, serializedItemBody } from "./asset-fields.ts";
import { rapidFireRequest, rapidFireScan, rememberTaggedEpc } from "./rapid-fire.ts";

const EPC = "E2801160600002043E8832AB";
const OTHER = "E2801160600002043E8832AC";

const ready = {
  busy: false,
  seen: [] as string[],
  purchaseDate: "2026-12-17",
  purchasePrice: "",
};

test("a rapid-fire scan submits a normalized EPC and ignores a scan while one is in flight", () => {
  const first = rapidFireScan({ ...ready, code: `  ${EPC.toLowerCase()} ` });
  assert.deepEqual(first, { action: "submit", epc: EPC });
  assert.deepEqual(rapidFireScan({ ...ready, busy: true, code: OTHER }), { action: "ignore" });
  assert.equal(rapidFireScan({ ...ready, code: "HELLO" }).action, "reject");
  const invalid = rapidFireScan({ ...ready, code: "HELLO" });
  assert.equal(invalid.action, "reject");
  if (invalid.action === "reject") {
    assert.equal(invalid.tone, "bad");
    assert.match(invalid.message, /24 hex/);
  }
});

test("the same sticker is rejected for this session, and a bad price or date does not submit", () => {
  const seen = rememberTaggedEpc([], EPC.toLowerCase());
  assert.deepEqual(seen, [EPC]);
  assert.deepEqual(rememberTaggedEpc(seen, EPC), [EPC]);
  const duplicate = rapidFireScan({ ...ready, seen, code: EPC });
  assert.equal(duplicate.action, "reject");
  if (duplicate.action === "reject") {
    assert.equal(duplicate.tone, "warn");
    assert.match(duplicate.message, /already tagged this session/);
  }
  const next = rapidFireScan({ ...ready, seen, code: OTHER });
  assert.deepEqual(next, { action: "submit", epc: OTHER });

  const price = rapidFireScan({ ...ready, code: EPC, purchasePrice: "12.345" });
  assert.equal(price.action, "reject");
  if (price.action === "reject") assert.match(price.message, /Purchase price/);
  const date = rapidFireScan({ ...ready, code: EPC, purchaseDate: "" });
  assert.equal(date.action, "reject");
  if (date.action === "reject") assert.match(date.message, /purchase date/);
});

test("the rapid-fire request leaves the asset tag blank and still validates a typed tag", () => {
  const request = rapidFireRequest({
    productId: "201",
    epc: EPC.toLowerCase(),
    purchaseDate: "2026-12-17",
    purchasePrice: "12.50",
  });
  assert.deepEqual(request, {
    productId: "201",
    epc: EPC,
    assetTag: "",
    noAssetTag: true,
    purchaseDate: "2026-12-17",
    purchasePrice: "12.50",
  });
  const body = serializedItemBody(request);
  assert.equal(body.manufacturer_serial_number, "");
  assert.equal(body.asset_serial_code, EPC);
  assert.equal(body.purchase_price, 12.5);

  const parsed = assetCreateInput({
    productId: "201",
    epc: EPC,
    purchaseDate: "2026-12-17",
    noAssetTag: true,
  });
  assert.equal(parsed.assetTag, "");
  assert.equal(parsed.noAssetTag, true);
  assert.equal(serializedItemBody(parsed).manufacturer_serial_number, "");
  assert.equal(assetCreateInput({ productId: "201", epc: EPC, noAssetTag: "true" }).noAssetTag, false);
  assert.throws(() => serializedItemBody({ ...request, noAssetTag: false }), (error: unknown) => {
    return error instanceof UserFacingError && /Asset tag/.test(error.message);
  });
  assert.throws(() => serializedItemBody({ ...request, assetTag: "bad\ntag" }), /Asset tag/);
  assert.throws(() => serializedItemBody({ ...request, assetTag: "x".repeat(81) }), /Asset tag/);
  const kept = serializedItemBody({ ...request, assetTag: " TAG-1 " });
  assert.equal(kept.manufacturer_serial_number, "TAG-1");
});
