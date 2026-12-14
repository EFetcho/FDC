import assert from "node:assert/strict";
import test from "node:test";
import { displayStatus, groupIdentifyReads, groupLabel } from "./identify.ts";

const HDMI = "HDMI 25ft";

test("groups sort by count, then name, and leave unknown and errors out", () => {
  const summary = groupIdentifyReads([
    { code: "h1", kind: "known", productName: HDMI, assetTag: "H-1", status: "Available" },
    { code: "x1", kind: "known", productName: "XLR", assetTag: "", status: "" },
    { code: "h2", kind: "known", productName: `  ${HDMI}  `, assetTag: "H-2", status: "Out" },
    { code: "h3", kind: "known", productName: HDMI, assetTag: "H-3", status: "Status not set" },
    { code: "x2", kind: "known", productName: "XLR", assetTag: "X-2", status: "Available" },
    { code: "beta", kind: "known", productName: "Beta", assetTag: "B", status: "Available" },
    { code: "alpha", kind: "known", productName: "Alpha", assetTag: "A", status: "Available" },
    { code: "beta2", kind: "known", productName: "Beta", assetTag: "B2", status: "Available" },
    { code: "alpha2", kind: "known", productName: "Alpha", assetTag: "A2", status: "Available" },
    { code: "blank", kind: "known", productName: "   ", assetTag: "Z", status: "Available" },
    { code: "miss", kind: "unknown" },
    { code: "miss2", kind: "unknown" },
    { code: "bad", kind: "error", message: "Lasso is busy. Trying again." },
    { code: "wait", kind: "pending" },
  ]);

  assert.deepEqual(summary.groups.map((group) => group.label), [
    groupLabel(HDMI, 3),
    "Alpha x2",
    "Beta x2",
    "XLR x2",
    "Unknown item x1",
  ]);
  assert.equal(summary.total, 10);
  assert.equal(summary.unknownCount, 2);
  assert.deepEqual(summary.unknown, [{ code: "miss" }, { code: "miss2" }]);
  assert.equal(summary.errorCount, 1);
  assert.deepEqual(summary.errors, [{ code: "bad", message: "Lasso is busy. Trying again." }]);
  assert.equal(summary.pendingCount, 1);
  assert.deepEqual(summary.groups[0]?.assets.map((asset) => asset.assetTag), ["H-1", "H-2", "H-3"]);
  assert.equal(summary.groups[0]?.assets[2]?.status, "");
  assert.equal(summary.groups[0]?.assets[1]?.status, "Out");
  assert.equal(summary.groups.find((group) => group.productName === "XLR")?.assets[0]?.assetTag, "");
});

test("an empty pass and a blank status stay quiet", () => {
  const summary = groupIdentifyReads([]);
  assert.equal(summary.total, 0);
  assert.deepEqual(summary.groups, []);
  assert.equal(summary.unknownCount, 0);
  assert.equal(summary.errorCount, 0);
  assert.equal(displayStatus("Status not set"), "");
  assert.equal(displayStatus(" Available "), "Available");
  assert.equal(groupLabel("HDMI 25ft", 8), "HDMI 25ft x8");
});
