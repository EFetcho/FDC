import assert from "node:assert/strict";
import test from "node:test";
import { UserFacingError } from "../errors.ts";
import { assetCreateInput, serializedItemBody } from "./asset-fields.ts";
import {
  batchConfirmLine,
  batchProgress,
  batchResultLine,
  batchSummary,
  leaveBatchLine,
  markStickerError,
  rapidFireRequest,
  rapidFireScan,
  rememberTaggedEpc,
  removeSticker,
  reviewButtonLabel,
  shouldStopBatch,
  stageSticker,
  stickersToSend,
  type QueuedSticker,
} from "./rapid-fire.ts";

const EPC = "E2801160600002043E8832AB";
const OTHER = "E2801160600002043E8832AC";
const THIRD = "E2801160600002043E8832AD";

const ready = {
  busy: false,
  queued: [] as string[],
  added: [] as string[],
  purchaseDate: "2026-12-17",
  purchasePrice: "",
};

test("a rapid-fire scan is staged on the wand and is not a Lasso write", () => {
  const first = rapidFireScan({ ...ready, code: `  ${EPC.toLowerCase()} ` });
  assert.deepEqual(first, { action: "stage", epc: EPC });
  assert.deepEqual(rapidFireScan({ ...ready, busy: true, code: OTHER }), { action: "ignore" });
  const invalid = rapidFireScan({ ...ready, code: "HELLO" });
  assert.equal(invalid.action, "reject");
  if (invalid.action === "reject") {
    assert.equal(invalid.tone, "bad");
    assert.match(invalid.message, /24 hex/);
  }
});

test("a sticker already queued or already added is rejected, and a bad price or date is not staged", () => {
  const queued = rapidFireScan({ ...ready, queued: [EPC], code: EPC.toLowerCase() });
  assert.equal(queued.action, "reject");
  if (queued.action === "reject") {
    assert.equal(queued.tone, "warn");
    assert.match(queued.message, /already in this batch/);
  }
  const added = rememberTaggedEpc([], EPC);
  const again = rapidFireScan({ ...ready, added, code: EPC });
  assert.equal(again.action, "reject");
  if (again.action === "reject") {
    assert.equal(again.tone, "warn");
    assert.match(again.message, /already added this session/);
  }
  assert.deepEqual(rapidFireScan({ ...ready, added, code: OTHER }), { action: "stage", epc: OTHER });

  const price = rapidFireScan({ ...ready, code: EPC, purchasePrice: "12.345" });
  assert.equal(price.action, "reject");
  if (price.action === "reject") assert.match(price.message, /Purchase price/);
  const date = rapidFireScan({ ...ready, code: EPC, purchaseDate: "" });
  assert.equal(date.action, "reject");
  if (date.action === "reject") assert.match(date.message, /purchase date/);
});

test("the batch list is newest first, failures stay, and the confirm copy names the item", () => {
  let queued: QueuedSticker[] = [];
  queued = stageSticker(queued, EPC.toLowerCase());
  queued = stageSticker(queued, OTHER);
  queued = stageSticker(queued, THIRD);
  assert.deepEqual(queued.map((item) => item.epc), [THIRD, OTHER, EPC]);
  assert.deepEqual(stickersToSend(queued).map((item) => item.epc), [EPC, OTHER, THIRD]);

  queued = removeSticker(queued, OTHER.toLowerCase());
  assert.deepEqual(queued.map((item) => item.epc), [THIRD, EPC]);
  queued = markStickerError(queued, EPC, "That RFID tag is already on an asset.");
  assert.equal(queued.find((item) => item.epc === EPC)?.error, "That RFID tag is already on an asset.");
  assert.equal(queued.find((item) => item.epc === THIRD)?.error, "");

  assert.equal(batchSummary(12, 0, 36), "12 queued · 0 added this session · 36 untracked in Lasso");
  assert.equal(batchSummary(0, 2, null), "0 queued · 2 added this session");
  assert.equal(batchProgress(4, 12), "Adding 4 of 12…");
  assert.equal(reviewButtonLabel(12), "Review & add 12 to Lasso");
  assert.equal(batchConfirmLine(12, "50' AC Extension Cord"), "Add 12 serialized assets to 50' AC Extension Cord in Lasso?");
  assert.equal(batchConfirmLine(1, "HDMI 25ft"), "Add 1 serialized asset to HDMI 25ft in Lasso?");
  assert.equal(batchResultLine(12, 0), "Added 12 to Lasso.");
  assert.equal(batchResultLine(1, 0), "Added 1 to Lasso.");
  assert.equal(batchResultLine(8, 4), "8 added. 4 still queued.");
  assert.equal(batchResultLine(0, 1), "0 added. 1 still queued.");
  assert.equal(leaveBatchLine(12), "12 stickers are queued and have not been added to Lasso.");
  assert.equal(leaveBatchLine(1), "1 sticker is queued and has not been added to Lasso.");
  assert.equal(shouldStopBatch("Lasso is limiting requests. Wait a minute, then try again."), true);
  assert.equal(shouldStopBatch("That RFID tag is already on an asset."), false);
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
