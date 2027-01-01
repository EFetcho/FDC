import assert from "node:assert/strict";
import test from "node:test";
import { store } from "../store.ts";
import { createSheet } from "./pull-sheet.ts";
import { mutateSheet, readAllSheets, readSheet, saveSheet } from "./pull-store.ts";

function counted(orderId: string, code: string) {
  return {
    id: code,
    code,
    assetId: code,
    productId: "1",
    productName: "Speaker",
    lineKey: "g:1",
    at: "2026-12-07T16:00:00.000Z",
    byEmail: "nate@fdcav.com",
    byName: "Nate",
  };
}

test("two sheets saved at the same time both stay", async () => {
  const previous = await store.get("warehouse:pull-sheets");
  try {
    await saveSheet(createSheet("1001", "pull"));
    await saveSheet(createSheet("1002", "pull"));
    await Promise.all([
      mutateSheet("1001", "pull", (sheet) => ({
        sheet: { ...sheet, scans: [...sheet.scans, counted("1001", "AAA")], seq: sheet.seq + 1 },
        result: null,
      })),
      mutateSheet("1002", "pull", (sheet) => ({
        sheet: { ...sheet, scans: [...sheet.scans, counted("1002", "BBB")], seq: sheet.seq + 1 },
        result: null,
      })),
    ]);
    const first = await readSheet("1001", "pull");
    const second = await readSheet("1002", "pull");
    assert.equal(first?.scans[0]?.code, "AAA");
    assert.equal(second?.scans[0]?.code, "BBB");
    const all = await readAllSheets();
    assert.equal(all["1001:pull"]?.scans.length, 1);
    assert.equal(all["1002:pull"]?.scans.length, 1);
  } finally {
    if (previous == null) await store.del("warehouse:pull-sheets");
    else await store.set("warehouse:pull-sheets", previous);
  }
});

test("two scans on the same sheet at the same time both stay", async () => {
  await saveSheet(createSheet("1003", "return"));
  await Promise.all([
    mutateSheet("1003", "return", (sheet) => ({
      sheet: { ...sheet, scans: [...sheet.scans, counted("1003", "CCC")], seq: sheet.seq + 1 },
      result: null,
    })),
    mutateSheet("1003", "return", (sheet) => ({
      sheet: { ...sheet, scans: [...sheet.scans, counted("1003", "DDD")], seq: sheet.seq + 1 },
      result: null,
    })),
  ]);
  const sheet = await readSheet("1003", "return");
  assert.deepEqual(
    sheet?.scans.map((scan) => scan.code).sort(),
    ["CCC", "DDD"],
  );
});

test("a sheet stored only in the older blob still opens", async () => {
  const previous = await store.get("warehouse:pull-sheets");
  const legacy = createSheet("1004", "pull");
  legacy.scans = [counted("1004", "EEE")];
  try {
    await store.set("warehouse:pull-sheets", JSON.stringify({ "1004:pull": legacy }));
    const sheet = await readSheet("1004", "pull");
    assert.equal(sheet?.scans[0]?.code, "EEE");
    const all = await readAllSheets();
    assert.equal(all["1004:pull"]?.scans[0]?.code, "EEE");
  } finally {
    if (previous == null) await store.del("warehouse:pull-sheets");
    else await store.set("warehouse:pull-sheets", previous);
  }
});
