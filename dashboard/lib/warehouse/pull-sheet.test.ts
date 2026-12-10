import assert from "node:assert/strict";
import test from "node:test";
import { groupLineItems } from "./orders.ts";
import {
  applyOverride,
  applyScan,
  approveAdd,
  arrangePullGroups,
  buildPullView,
  canFinish,
  chooseLine,
  countsByLine,
  createSheet,
  finishSheet,
  NOT_SENT_TO_LASSO,
  openIssues,
  neededCount,
  pauseSheet,
  pullTotals,
  resumeSheet,
  sheetLinesFromGroups,
  type SheetActor,
  type SheetLine,
} from "./pull-sheet.ts";
import { identifyForPull } from "./rfid-service.ts";

const actor: SheetActor = { email: "nix@firstduecom.com", name: "John Nix", at: "2026-12-10T15:00:00.000Z" };

function lines(): SheetLine[] {
  return sheetLinesFromGroups([
    {
      id: "audio",
      name: "Audio",
      lines: [
        { product: "QSC K12.2", quantity: "2", productId: "55", warehouse: "947" },
        { product: "Shure SM58", quantity: "1", productId: "", warehouse: "" },
      ],
    },
    {
      id: "video",
      name: "Video",
      lines: [{ product: "QSC K12.2", quantity: "1", productId: "55", warehouse: "" }],
    },
  ]);
}

test("line items keep the product id and warehouse id used to match a scan", () => {
  const groups = groupLineItems(
    [{ order_group: "g1", product: 55, product_name: "QSC K12.2", quantity: "2", warehouse: 947 }],
    [{ id: "g1", name: "Audio" }],
    [],
  );
  assert.equal(groups[0]?.lines[0]?.productId, "55");
  assert.equal(groups[0]?.lines[0]?.warehouse, "947");
  assert.equal(groups[0]?.lines[0]?.product, "QSC K12.2");
});

test("the same product in one group adds its quantities, and a scan fills the open line first", () => {
  const sheetLines = lines();
  assert.equal(sheetLines.find((line) => line.groupId === "audio" && line.productId === "55")?.needed, 2);
  const audio = sheetLines.find((line) => line.groupId === "audio" && line.productId === "55")!;
  const video = sheetLines.find((line) => line.groupId === "video")!;
  const chosen = chooseLine(sheetLines, new Map([[audio.key, 2]]), { productId: "55", productName: "Something else" });
  assert.equal(chosen?.key, video.key);
});

test("a scan counts against the product id, and the same serialized item cannot count twice", () => {
  const sheetLines = lines();
  const first = applyScan(createSheet("order-1", "pull"), sheetLines, actor, {
    ok: true,
    code: "fd-qsc-1001",
    assetId: "asset-1",
    productId: "55",
    productName: "Renamed in Lasso",
  });
  assert.equal(first.effect, "counted");
  assert.equal(first.message, "QSC K12.2 counted. 1 left.");
  const audio = sheetLines.find((line) => line.groupId === "audio" && line.productId === "55")!;
  assert.equal(countsByLine(first.sheet).get(audio.key), 1);

  const again = applyScan(first.sheet, sheetLines, actor, {
    ok: true,
    code: "FD-QSC-1001",
    assetId: "asset-1",
    productId: "55",
    productName: "QSC K12.2",
  });
  assert.equal(again.effect, "duplicate");
  assert.equal(again.sheet.scans.length, 1);
  assert.equal(again.sheet.duplicateCount, 1);

  const otherCodeSameAsset = applyScan(first.sheet, sheetLines, actor, {
    ok: true,
    code: "E280116060000209A1B2C3D4",
    assetId: "asset-1",
    productId: "55",
    productName: "QSC K12.2",
  });
  assert.equal(otherCodeSameAsset.effect, "duplicate");
  assert.equal(otherCodeSameAsset.sheet.scans.length, 1);
});

test("a product with no id matches the line name, and a name miss is not added by itself", () => {
  const sheetLines = lines();
  const named = applyScan(createSheet("order-1", "pull"), sheetLines, actor, {
    ok: true,
    code: "FD-SM58-1",
    assetId: "mic-1",
    productId: "",
    productName: "shure   sm58",
  });
  assert.equal(named.effect, "counted");
  assert.match(named.message, /filled/);

  const missed = applyScan(named.sheet, sheetLines, actor, {
    ok: true,
    code: "FD-EXTRA-1",
    assetId: "extra-1",
    productId: "999",
    productName: "Fogger",
  });
  assert.equal(missed.effect, "unmatched");
  assert.equal(missed.sheet.adds.length, 0);
  assert.equal(missed.sheet.unmatched.length, 1);
  assert.equal(missed.sheet.unmatched[0]?.productName, "Fogger");
});

test("add to order waits for a tap and stays not sent until a later write", () => {
  const sheetLines = lines();
  const missed = applyScan(createSheet("order-1", "pull"), sheetLines, actor, {
    ok: true,
    code: "FD-EXTRA-1",
    assetId: "extra-1",
    productId: "999",
    productName: "Fogger",
  });
  const scanId = missed.sheet.unmatched[0]!.id;
  const approved = approveAdd(missed.sheet, scanId, { ...actor, at: "2026-12-10T15:05:00.000Z" });
  assert.equal(approved.ok, true);
  if (!approved.ok) return;
  assert.equal(approved.sheet.unmatched.length, 0);
  assert.equal(approved.add.status, "pending");
  assert.equal(approved.add.message, NOT_SENT_TO_LASSO);
  assert.equal(approved.add.byEmail, actor.email);
  assert.equal(approveAdd(approved.sheet, scanId, actor).ok, false);
});

test("pause keeps the scans, and resume opens the same sheet", () => {
  const sheetLines = lines();
  const counted = applyScan(createSheet("order-1", "pull"), sheetLines, actor, {
    ok: true,
    code: "FD-QSC-1",
    assetId: "asset-1",
    productId: "55",
    productName: "QSC K12.2",
  });
  const paused = pauseSheet(counted.sheet, "2026-12-10T16:00:00.000Z");
  assert.equal(paused.status, "paused");
  assert.equal(paused.scans.length, 1);
  const resumed = resumeSheet(paused);
  assert.equal(resumed.status, "active");
  assert.equal(resumed.scans[0]?.assetId, "asset-1");
  assert.equal(resumeSheet(resumed).status, "active");
});

test("complete stays blocked until every short, error, and pending add is overridden", () => {
  const sheetLines = lines();
  let sheet = createSheet("order-1", "return");
  sheet = applyScan(sheet, sheetLines, actor, { ok: false, code: "NOPE", message: "No asset uses that barcode." }).sheet;
  const missed = applyScan(sheet, sheetLines, actor, {
    ok: true,
    code: "FD-EXTRA-1",
    assetId: "extra-1",
    productId: "999",
    productName: "Fogger",
  });
  sheet = missed.sheet;
  const approved = approveAdd(sheet, sheet.unmatched[0]!.id, actor);
  assert.equal(approved.ok, true);
  if (!approved.ok) return;
  sheet = approved.sheet;

  assert.equal(canFinish(sheet, sheetLines), false);
  const kinds = openIssues(sheet, sheetLines).map((issue) => issue.kind).sort();
  assert.deepEqual(kinds, ["add-pending", "lookup", "short", "short", "short"]);

  const guard = finishSheet(sheet, sheetLines, actor);
  assert.equal(guard.ok, false);

  for (const issue of openIssues(sheet, sheetLines)) {
    sheet = applyOverride(sheet, issue.key, issue.kind === "short" ? "Show went out short" : "", {
      ...actor,
      at: "2026-12-10T18:00:00.000Z",
    });
  }
  assert.equal(openIssues(sheet, sheetLines).length, 0);
  const short = sheet.overrides.find((item) => item.issueKey.startsWith("short:"));
  assert.equal(short?.byEmail, "nix@firstduecom.com");
  assert.equal(short?.at, "2026-12-10T18:00:00.000Z");
  assert.equal(short?.note, "Show went out short");

  const done = finishSheet(sheet, sheetLines, { ...actor, at: "2026-12-10T18:05:00.000Z" });
  assert.equal(done.ok, true);
  if (!done.ok) return;
  assert.equal(done.sheet.status, "complete");
  assert.equal(done.sheet.completedByName, "John Nix");
  assert.equal(done.sheet.completedAt, "2026-12-10T18:05:00.000Z");
  assert.equal(buildPullView(done.sheet, sheetLines).canComplete, false);
  assert.equal(pauseSheet(done.sheet, actor.at).status, "complete");
});

test("an RFID serial that conversion would reject still identifies for a pull", async () => {
  const previous = process.env.LASSO_API_KEY;
  delete process.env.LASSO_API_KEY;
  try {
    const found = await identifyForPull("E280116060000209A1B2C3D4");
    assert.equal(found.ok, true);
    if (found.ok) {
      assert.equal(found.productName, "Show Workbox");
      assert.equal(found.assetId, "sample-workbox");
    }
  } finally {
    if (previous === undefined) delete process.env.LASSO_API_KEY;
    else process.env.LASSO_API_KEY = previous;
  }
});

test("an explicit zero quantity stays zero, and a blank quantity stays one", () => {
  assert.equal(neededCount("0"), 0);
  assert.equal(neededCount(""), 1);
  assert.equal(neededCount("4"), 4);
});

test("zero-need lines leave the list and filled lines sort under open work", () => {
  const arranged = arrangePullGroups([
    {
      id: "audio",
      name: "Audio",
      lines: [
        { key: "filled", needed: 2, remaining: 0, name: "Filled mic" },
        { key: "open", needed: 4, remaining: 3, name: "Open speaker" },
        { key: "zero", needed: 0, remaining: 0, name: "Spare case" },
      ],
    },
    {
      id: "video",
      name: "Video",
      lines: [{ key: "done-video", needed: 1, remaining: 0, name: "Done screen" }],
    },
    {
      id: "lights",
      name: "Lights",
      lines: [{ key: "open-light", needed: 2, remaining: 2, name: "Open par" }],
    },
  ]);
  assert.deepEqual(arranged.active.map((group) => group.name), ["Audio", "Lights", "Video"]);
  assert.deepEqual(arranged.active[0]?.lines.map((line) => line.key), ["open", "filled"]);
  assert.deepEqual(arranged.nothing.map((item) => item.line.key), ["zero"]);
  assert.equal(arranged.nothing[0]?.groupName, "Audio");
});

test("the badge totals count pulled only up to needed, and extras separately", () => {
  const totals = pullTotals(
    [
      { needed: 4, scanned: 5, remaining: 0 },
      { needed: 8, scanned: 3, remaining: 5 },
      { needed: 0, scanned: 1, remaining: 0 },
    ],
    { unmatched: 1, lookupErrors: 0, failedAdds: 0 },
  );
  assert.deepEqual(totals, { needed: 12, pulled: 7, left: 5, extra: 3, errors: 0 });
});
