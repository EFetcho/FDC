import assert from "node:assert/strict";
import test from "node:test";
import demoRows from "../../fixtures/crm-pl-needs-routing.json" with { type: "json" };
import { CRM_PL_MANAGE, PERMISSION_GRANTS, canManageProjectPl, projectPlManageHttpStatus } from "../permissions.ts";
import {
  ROUTING_APPROVE,
  assertRoutingDecision,
  chargeIdMatches,
  chargesFromSheet,
  confirmChargeRow,
  findChargeById,
  locateChargeForWrite,
  parseNeedsRoutingRows,
  parseSheetAmount,
  unreviewedCharges,
} from "./needs-routing.ts";
import { writeNeedsRoutingDecision, type NeedsRoutingSheet } from "./needs-routing-store.ts";

const ERIC = "fetcho@firstduecom.com";
const DAJNOWSKI = "dajnowski@firstduecom.com";
const HIRE = "new.hire@firstduecom.com";
const SHOWS = ["Parkview Leadership Summit", "Embassy Theatre Gala", "Clyde Theatre Concert"];

function sheetFrom(values: string[][]): NeedsRoutingSheet & { writes: { row: number; decision: string }[] } {
  const rows = values.map((row) => [...row]);
  const writes: { row: number; decision: string }[] = [];
  return {
    writes,
    async readRange() {
      return rows.map((row) => [...row]);
    },
    async readRow(rowNumber: number) {
      return [...(rows[rowNumber - 1] ?? [])];
    },
    async writeDecision(rowNumber: number, decision: string) {
      writes.push({ row: rowNumber, decision });
      const row = rows[rowNumber - 1] ?? [];
      while (row.length < 9) row.push("");
      row[7] = decision;
      rows[rowNumber - 1] = row;
    },
  };
}

test("crm.pl.manage is owners only, and Sales cannot review charges", () => {
  assert.equal(CRM_PL_MANAGE, "crm.pl.manage");
  assert.deepEqual(PERMISSION_GRANTS[CRM_PL_MANAGE], { owners: true, roles: [] });
  assert.equal(canManageProjectPl({ email: ERIC, role: "ADMIN" }), true);
  assert.equal(canManageProjectPl({ email: ERIC, role: "owner" }), true);
  assert.equal(canManageProjectPl({ email: DAJNOWSKI, role: "SALES" }), false);
  assert.equal(canManageProjectPl({ email: HIRE, role: "SALES" }), false);
  assert.equal(canManageProjectPl({ email: HIRE, role: "ADMIN" }), false);
  assert.equal(projectPlManageHttpStatus({ email: ERIC, role: "ADMIN" }), 200);
  assert.equal(projectPlManageHttpStatus({ email: DAJNOWSKI, role: "SALES" }), 403);
  assert.equal(projectPlManageHttpStatus(null), 401);
});

test("Needs Routing parsing keeps unreviewed rows and skips a filled decision", () => {
  assert.equal(parseSheetAmount("$1,249.00"), 1249);
  assert.equal(parseSheetAmount("($42.18)"), -42.18);
  const charges = parseNeedsRoutingRows(demoRows as string[][]);
  assert.equal(charges.length, 7);
  assert.equal(charges[0]?.merchant, "Home Depot");
  assert.equal(charges[0]?.suggestedShow, "Parkview Leadership Summit");
  assert.equal(charges[0]?.id, "chg-1001");
  assert.equal(charges[0]?.amount, 186.42);
  assert.equal(charges[0]?.cardLast4, "2093");
  assert.equal(charges[1]?.cardLast4, "1012");
  assert.equal(charges[3]?.cardLast4, "2077");
  assert.equal(charges[2]?.cardLast4, null);
  const pending = unreviewedCharges(charges);
  assert.equal(pending.length, 6);
  assert.equal(pending.some((row) => row.id === "chg-1000"), false);
  assert.equal(chargesFromSheet(demoRows as string[][]).count, 6);
  assert.equal(pending.find((row) => row.id === "chg-1004")?.suggestedShow, "");
});

test("a decision write matches column I and refuses a moved row", async () => {
  const values = (demoRows as string[][]).map((row) => [...row]);
  const found = findChargeById(values, "chg-1002");
  assert.equal(found?.rowNumber, 3);
  assert.equal(chargeIdMatches(values[2], "chg-1002"), true);
  assert.equal(locateChargeForWrite(values, "chg-1002").rowNumber, 3);

  const sheet = sheetFrom(values);
  const written = await writeNeedsRoutingDecision(sheet, {
    id: "chg-1002",
    decision: ROUTING_APPROVE,
    shows: SHOWS,
  });
  assert.equal(written.decision, "ok");
  assert.deepEqual(sheet.writes, [{ row: 3, decision: "ok" }]);
  const after = await sheet.readRange();
  assert.equal(after[2]?.[7], "ok");
  assert.equal(after[2]?.[8], "chg-1002");
  assert.equal(chargesFromSheet(after).count, 5);

  const moved = (demoRows as string[][]).map((row) => [...row]);
  const shifted = sheetFrom(moved);
  shifted.readRow = async (rowNumber: number) => {
    if (rowNumber === 3) return ["AMEX", "2026-05-01", "Someone else", "$1.00", "", "low", "", "", "chg-9999"];
    return [...(moved[rowNumber - 1] ?? [])];
  };
  await assert.rejects(
    () => writeNeedsRoutingDecision(shifted, { id: "chg-1002", decision: "ok", shows: SHOWS }),
    /moved on the sheet/,
  );
  assert.equal(shifted.writes.length, 0);

  assert.throws(() => confirmChargeRow(["AMEX", "", "Uber", "", "", "", "", "", "other-id"], "chg-1002"), /moved/);
  assert.throws(() => locateChargeForWrite(demoRows as string[][], "missing"), /no longer/);
  assert.throws(() => assertRoutingDecision("ok", SHOWS, ""), /suggested show/);
  assert.throws(() => assertRoutingDecision("not-a-show", SHOWS, "Parkview Leadership Summit"), /routing choices/);
  assertRoutingDecision("inventory", SHOWS, "");
  assertRoutingDecision("vinyl", SHOWS, "");
  assertRoutingDecision("Parkview Leadership Summit", SHOWS, "");
});
