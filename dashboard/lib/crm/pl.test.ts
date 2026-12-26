import assert from "node:assert/strict";
import test from "node:test";
import eventFixture from "../../fixtures/crm-pl-event.json" with { type: "json" };
import indexFixture from "../../fixtures/crm-pl-index.json" with { type: "json" };
import { crmNavLinks } from "../finance/nav.ts";
import { limitedMiddlewareDecision, PERMISSION_GRANTS, projectPlHttpStatus, projectPlManageHttpStatus, CRM_PL_MANAGE, CRM_PL_VIEW } from "../permissions.ts";
import {
  COSTS_UNTRACKED_WARNING,
  ESTIMATE_TAG,
  HOUSE_OVERHEAD_RATE,
  NET_AFTER_HOUSE_PENDING_LABEL,
  PAYROLL_PENDING_LABEL,
  PAYROLL_PENDING_NOTE,
  expenseWho,
  groupExpenses,
  displayPayrollCost,
  houseAllocation,
  houseOverhead,
  houseOverheadLabel,
  houseRollupDisplay,
  lassoEventIdFromUrl,
  marginIsOverstated,
  parseProjectPl,
  parseProjectPlIndex,
  payrollCostFromGross,
  payrollNetLabel,
  plEventKey,
  PL_INDEX_KEY,
  projectPlSummary,
  projectPlTotals,
  rollupTotals,
  sourceLabel,
  type ProjectPlSummary,
} from "./pl.ts";

const ERIC = "fetcho@firstduecom.com";
const DAJNOWSKI = "dajnowski@firstduecom.com";
const NIX = "nix@firstduecom.com";
const OCHOA = "ochoa@firstduecom.com";
const HIRE = "new.hire@fdcav.com";

test("crm.pl.view is the owner and the Sales role, not a person list", () => {
  assert.equal(CRM_PL_VIEW, "crm.pl.view");
  assert.deepEqual(PERMISSION_GRANTS[CRM_PL_VIEW], { owners: true, roles: ["SALES"] });
  assert.equal(JSON.stringify(PERMISSION_GRANTS[CRM_PL_VIEW]).includes("@"), false);
  assert.equal(JSON.stringify(PERMISSION_GRANTS[CRM_PL_VIEW]).includes("dajnowski"), false);

  assert.equal(projectPlHttpStatus({ email: ERIC, role: "ADMIN" }), 200);
  assert.equal(projectPlHttpStatus({ email: ERIC, role: "SALES" }), 200);
  assert.equal(projectPlHttpStatus({ email: "fetcho@firstduecom.com", role: "owner" }), 200);
  assert.equal(projectPlHttpStatus({ email: DAJNOWSKI, role: "SALES" }), 200);
  assert.equal(projectPlHttpStatus({ email: HIRE, role: "SALES" }), 200);
  assert.equal(projectPlHttpStatus({ email: "jordan.hale@fdcav.com", role: "SALES" }), 200);

  assert.equal(projectPlHttpStatus({ email: HIRE, role: "ADMIN" }), 403);
  assert.equal(projectPlHttpStatus({ email: HIRE, role: "WAREHOUSE" }), 403);
  assert.equal(projectPlHttpStatus({ email: DAJNOWSKI, role: "ADMIN" }), 403);
  assert.equal(projectPlHttpStatus({ email: DAJNOWSKI, role: "WAREHOUSE" }), 403);
  assert.equal(projectPlHttpStatus({ email: NIX, role: "SALES" }), 403);
  assert.equal(projectPlHttpStatus({ email: NIX, role: "WAREHOUSE" }), 403);
  assert.equal(projectPlHttpStatus({ email: OCHOA, role: "WAREHOUSE" }), 403);
  assert.equal(projectPlHttpStatus({ email: OCHOA, role: "SALES" }), 403);
  assert.equal(projectPlHttpStatus({ email: "other@fdcav.com", role: "owner" }), 403);
  assert.equal(projectPlHttpStatus(null), 401);
  assert.equal(projectPlHttpStatus({ email: " ", role: "SALES" }), 401);

  const salesNav = crmNavLinks({ role: "SALES", showFinance: false, showProjectPl: true });
  assert.equal(salesNav.some((link) => link.id === "financials"), false);
  assert.equal(salesNav.find((link) => link.id === "pl")?.href, "/crm/pl");
  assert.equal(salesNav.find((link) => link.id === "pl")?.label, "Project P&L");
  const hidden = crmNavLinks({ role: "ADMIN", showFinance: false, showProjectPl: false });
  assert.equal(hidden.some((link) => link.id === "pl"), false);
  const ownerNav = crmNavLinks({ role: "ADMIN", showFinance: true, showProjectPl: true });
  assert.equal(ownerNav.find((link) => link.id === "financials")?.href, "/financials");
  assert.equal(ownerNav.find((link) => link.id === "pl")?.href, "/crm/pl");

  assert.equal(limitedMiddlewareDecision("/crm/pl", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/crm/pl", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/crm/pl/1021467", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/crm/pl", "full", NIX).type, "redirect");
  assert.equal(limitedMiddlewareDecision("/api/crm/pl", "full", NIX).type, "json");
  assert.equal(limitedMiddlewareDecision("/api/crm/pl/1021467", "full", OCHOA).type, "json");
  assert.equal(limitedMiddlewareDecision("/financials", "full", DAJNOWSKI).type, "redirect");
  assert.equal(CRM_PL_MANAGE, "crm.pl.manage");
  assert.equal(projectPlManageHttpStatus({ email: ERIC, role: "ADMIN" }), 200);
  assert.equal(projectPlManageHttpStatus({ email: DAJNOWSKI, role: "SALES" }), 403);
  assert.equal(limitedMiddlewareDecision("/api/crm/pl/needs-routing", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/crm/pl/1021467/status", "full", DAJNOWSKI).type, "next");
});

test("a Lasso event URL matches the numeric id and a quote URL does not", () => {
  assert.equal(lassoEventIdFromUrl("https://fdcav.lasso.io/events/1021467"), "1021467");
  assert.equal(lassoEventIdFromUrl("https://fdcav.lasso.io/events/1021467/"), "1021467");
  assert.equal(lassoEventIdFromUrl("https://fdcav.lasso.io/events/1021467/overview"), "1021467");
  assert.equal(lassoEventIdFromUrl("https://FDCAV.lasso.io/events/1021467?tab=crew"), "1021467");
  assert.equal(lassoEventIdFromUrl("https://app.lasso.io/quotes/parkview-summit"), null);
  assert.equal(lassoEventIdFromUrl("https://fdcav.lasso.io/quotes/1021467"), null);
  assert.equal(lassoEventIdFromUrl(""), null);
  assert.equal(lassoEventIdFromUrl(null), null);
  assert.equal(plEventKey("1021467"), "crm:pl:event:1021467");
  assert.equal(PL_INDEX_KEY, "crm:pl:index");
  assert.throws(() => plEventKey("events/1021467"), /numeric/);
});

test("totals use expense lines, and pending payroll is null rather than zero", () => {
  const pending = projectPlTotals({ contracted: 1000, expenses: [], inHousePayroll: null });
  assert.equal(pending.directCosts, 0);
  assert.equal(pending.grossProfit, 1000);
  assert.equal(pending.marginPct, 100);
  assert.equal(pending.netAfterPayroll, null);

  const knownZero = projectPlTotals({ contracted: 1000, expenses: [], inHousePayroll: 0 });
  assert.equal(knownZero.netAfterPayroll, 1000);

  const withLine = projectPlTotals({
    contracted: 1000,
    expenses: [{ amount: 100 }],
    inHousePayroll: 50,
  });
  assert.equal(withLine.directCosts, 100);
  assert.equal(withLine.grossProfit, 900);
  assert.equal(withLine.netAfterPayroll, 850);
  assert.equal(withLine.marginPct, 90);
});

test("the sample record keeps expense people and drops in-house wage names", () => {
  const record = parseProjectPl(eventFixture);
  const body = JSON.stringify(record);
  assert.equal(body.includes("Alex Rivera"), false);
  assert.equal(body.includes("Sam Cole"), false);
  assert.deepEqual(record.inHousePayroll, { amount: 6400, status: "ESTIMATED" });
  assert.deepEqual(Object.keys(record.inHousePayroll).sort(), ["amount", "status"]);
  assert.equal("payrollPeople" in record, false);
  assert.equal("costsTracked" in record, false);

  const perDiem = record.expenses.find((line) => line.category === "per diem");
  const mileage = record.expenses.find((line) => line.category === "mileage");
  assert.equal(perDiem?.person, "Riley Chen");
  assert.equal(expenseWho(perDiem!), "Riley Chen · Crew per diem");
  assert.equal(sourceLabel(perDiem!.source), "Per diem");
  assert.equal(perDiem?.estimated, true);
  assert.equal(mileage?.person, "Casey Brooks");
  assert.equal(mileage?.vendor, "");
  assert.equal(expenseWho(mileage!), "Casey Brooks");
  assert.equal(sourceLabel(record.expenses.find((line) => line.vendor === "Stagehand Local")!.source), "Freelancer");
  assert.equal(sourceLabel(record.expenses.find((line) => line.vendor === "United")!.source), "Airfare");
  assert.equal(sourceLabel(record.expenses.find((line) => line.vendor === "Penske")!.source), "Subrental");
  assert.equal(record.expenses.find((line) => line.vendor === "Crew meal")?.estimated, true);
  assert.equal(record.expenses.find((line) => line.vendor === "Hilton Fort Wayne")?.estimated, false);
  assert.equal(ESTIMATE_TAG, "est.");

  assert.equal(record.costCoverage, "full");
  assert.equal(marginIsOverstated(record.costCoverage), false);
  assert.deepEqual(record.notes, [
    "Sheet labor is $500 higher than QuickBooks invoice 10421.",
    "Mileage waits on the reimbursement sheet.",
  ]);
  assert.deepEqual(record.totals, projectPlTotals({
    contracted: record.revenue.contracted,
    expenses: record.expenses,
    inHousePayroll: record.inHousePayroll.amount,
  }));
  assert.equal(record.totals.directCosts, 11434);
  assert.equal(record.totals.grossProfit, 29766);
  assert.equal(record.totals.marginPct, 72.25);
  assert.equal(record.totals.netAfterPayroll, 23366);

  const groups = groupExpenses(record.expenses);
  assert.equal(groups.some((group) => group.category === "per diem"), true);
  assert.equal(groups.some((group) => group.category === "mileage"), true);
  assert.equal(JSON.stringify(groups).includes("Alex Rivera"), false);

  const index = parseProjectPlIndex(indexFixture);
  assert.deepEqual(index.events[0], projectPlSummary(record));
  const rollup = rollupTotals(index.events);
  assert.equal(rollup.untrackedCount, 1);
  assert.equal(rollup.pendingPayrollCount, 1);
  assert.equal(rollup.fullyTracked.count, 1);
  assert.equal(rollup.fullyTracked.marginPct, 72.25);
  assert.equal(rollup.fullyTracked.netAfterPayroll, 23366);
  assert.equal(rollup.netAfterPayroll, 23366);
  assert.equal(rollup.revenue, 65700);
  assert.equal(rollup.payrollKnown.count, 1);
  assert.equal(rollup.payrollKnown.grossProfit, 29766);
  assert.equal(rollup.grossProfit, 54266);
  assert.notEqual(rollup.payrollKnown.grossProfit, rollup.grossProfit);
  assert.equal(rollup.payrollKnown.netAfterPayroll, 23366);
  assert.equal(payrollNetLabel(1, 2), "Payroll known (1 of 2 projects)");
  assert.equal(payrollNetLabel(5, 29), "Payroll known (5 of 29 projects)");
  assert.equal(
    displayPayrollCost({ revenue: 10556.5, directCosts: 3274.86, inHousePayroll: null, netAfterPayroll: 5150.86 }),
    2130.78,
  );
  assert.equal(
    displayPayrollCost({ revenue: 10556.5, directCosts: 3274.86, inHousePayroll: 2130.78, netAfterPayroll: 5150.86 }),
    2130.78,
  );
  assert.equal(
    displayPayrollCost({ revenue: 1000, directCosts: 100, inHousePayroll: 40, netAfterPayroll: 850 }),
    40,
  );
  assert.equal(displayPayrollCost({ revenue: 1000, directCosts: 0, inHousePayroll: 0, netAfterPayroll: 1000 }), 0);
  assert.equal(displayPayrollCost({ revenue: 24500, directCosts: 0, inHousePayroll: null, netAfterPayroll: null }), null);
  assert.equal(payrollCostFromGross(29766, 23366), 6400);
  assert.equal(payrollCostFromGross(24500, null), null);
  assert.equal(COSTS_UNTRACKED_WARNING, "Costs not fully tracked, so margin is overstated");
  assert.equal(PAYROLL_PENDING_LABEL, "Payroll pending");
  assert.equal(PAYROLL_PENDING_NOTE, "Payroll is pending and is left out of net.");
  assert.equal(marginIsOverstated(index.events[1].costCoverage), true);
  assert.equal(index.events[1].inHousePayroll, null);
  assert.equal(index.events[1].netAfterPayroll, null);
  assert.equal(index.events[1].directCosts, 0);
});

test("coverage, estimates, and pending payroll follow the export", () => {
  const pending = structuredClone(eventFixture) as Record<string, unknown>;
  const payroll = pending.inHousePayroll as Record<string, unknown>;
  payroll.amount = null;
  payroll.status = "PENDING";
  payroll.lines = [{ name: "Alex Rivera", amount: 6400 }];
  const totals = pending.totals as Record<string, unknown>;
  totals.netAfterPayroll = null;
  pending.costCoverage = "none";
  const parsed = parseProjectPl(pending);
  assert.equal(parsed.inHousePayroll.amount, null);
  assert.equal(parsed.totals.netAfterPayroll, null);
  assert.equal(JSON.stringify(parsed).includes("Alex Rivera"), false);
  assert.equal(marginIsOverstated(parsed.costCoverage), true);
  assert.equal(parsed.expenses.find((line) => line.person === "Riley Chen")?.person, "Riley Chen");

  const trackedFlag = structuredClone(eventFixture) as Record<string, unknown>;
  delete trackedFlag.costCoverage;
  trackedFlag.costsTracked = false;
  assert.equal(parseProjectPl(trackedFlag).costCoverage, "none");
  const fullFlag = structuredClone(eventFixture) as Record<string, unknown>;
  delete fullFlag.costCoverage;
  fullFlag.costsTracked = true;
  assert.equal(parseProjectPl(fullFlag).costCoverage, "full");

  const partial = structuredClone(indexFixture) as { events: Record<string, unknown>[] };
  partial.events[1].costCoverage = "partial";
  partial.events[1].directCosts = 1000;
  partial.events[1].grossProfit = 23500;
  partial.events[1].marginPct = 95.92;
  partial.events[1].inHousePayroll = null;
  partial.events[1].netAfterPayroll = null;
  const partialIndex = parseProjectPlIndex(partial);
  assert.equal(partialIndex.events[1].costCoverage, "partial");
  assert.equal(rollupTotals(partialIndex.events).untrackedCount, 1);
  assert.equal(marginIsOverstated("partial"), true);

  const alias = structuredClone(eventFixture) as { expenses: Record<string, unknown>[] };
  alias.expenses[1].category = "airfare";
  assert.equal(parseProjectPl(alias).expenses[1].category, "flights");

  const noName = structuredClone(eventFixture) as { expenses: Record<string, unknown>[] };
  delete noName.expenses[0].vendor;
  delete noName.expenses[0].person;
  assert.throws(() => parseProjectPl(noName), /vendor or a person/);

  const overhead = structuredClone(eventFixture) as Record<string, unknown>;
  overhead.houseOverhead = 5000;
  assert.throws(() => parseProjectPl(overhead), /unknown field/);

  const zeroAsPending = structuredClone(eventFixture) as { inHousePayroll: { amount: number | null }; totals: { netAfterPayroll: number | null } };
  zeroAsPending.inHousePayroll.amount = null;
  zeroAsPending.totals.netAfterPayroll = 29766;
  assert.throws(() => parseProjectPl(zeroAsPending), /null while payroll is pending/);

  const categories = structuredClone(eventFixture) as { expenses: { category: string }[] };
  categories.expenses[0].category = "parking/tolls";
  categories.expenses[1].category = "freight";
  categories.expenses[2].category = "entertainment";
  categories.expenses[3].category = "ground transport";
  categories.expenses[4].category = "equipment subrental";
  categories.expenses[5].category = "supplies";
  categories.expenses[6].category = "venue fees";
  const categorized = parseProjectPl(categories);
  assert.equal(categorized.expenses[0].category, "parking/tolls");
  assert.equal(categorized.expenses[1].category, "shipping");
  assert.equal(categorized.expenses[2].category, "client entertainment");
  assert.equal(categorized.expenses[3].category, "ground transport");
  assert.equal(categorized.expenses[4].category, "equipment subrental");
  assert.equal(categorized.expenses[5].category, "supplies");
  assert.equal(categorized.expenses[6].category, "venue fees");
});

test("a bad note is shortened or skipped and the rest of the event stays", () => {
  const long = structuredClone(eventFixture) as {
    notes: unknown[];
    sourceNote: string;
    expenses: { notes: string; vendor: string }[];
    revenue: { contracted: number };
  };
  const kept = "Sheet still disagrees with QuickBooks.";
  long.notes = ["n".repeat(1500), "x".repeat(2500), 12, kept];
  long.sourceNote = "s".repeat(3000);
  long.expenses[0].notes = "e".repeat(2500);
  const parsed = parseProjectPl(long);
  assert.equal(parsed.notes[0].length, 1500);
  assert.equal(parsed.notes[1].length, 2000);
  assert.equal(parsed.notes[1], "x".repeat(2000));
  assert.equal(parsed.notes[2], kept);
  assert.equal(parsed.notes.includes("12"), false);
  assert.equal(parsed.sourceNote.length, 2000);
  assert.equal(parsed.expenses[0].notes.length, 2000);
  assert.equal(parsed.revenue.contracted, 41200);
  assert.equal(parsed.totals.netAfterPayroll, 23366);

  const notesNotAList = structuredClone(eventFixture) as { notes: unknown };
  notesNotAList.notes = "one long string instead of a list";
  const skipped = parseProjectPl(notesNotAList);
  assert.deepEqual(skipped.notes, []);
  assert.equal(skipped.eventName, "Parkview Leadership Summit");
});

function summary(partial: Partial<ProjectPlSummary> & Pick<ProjectPlSummary, "lassoEventId" | "revenue" | "grossProfit" | "inHousePayroll" | "netAfterPayroll">): ProjectPlSummary {
  return {
    lassoCode: "C",
    eventName: partial.lassoEventId,
    client: "Client",
    startDate: "2026-01-01",
    endDate: "2026-01-01",
    directCosts: 0,
    marginPct: 0,
    costCoverage: "full",
    status: "Final",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

test("house overhead is 20.5% of contracted revenue and stays out of stored fields", () => {
  assert.equal(HOUSE_OVERHEAD_RATE, 0.205);
  assert.equal(houseOverheadLabel(), "House overhead (20.5% of revenue)");
  assert.equal(NET_AFTER_HOUSE_PENDING_LABEL, "before in-house payroll (pending)");

  assert.equal(houseOverhead(41200), 8446);
  assert.equal(houseOverhead(24500), 5022.5);
  assert.equal(houseOverhead(3), 0.62);
  assert.equal(houseOverhead(0), 0);
  assert.equal(houseOverhead(0.001), 0);

  const parkview = houseAllocation({ contracted: 41200, grossProfit: 29766, inHousePayroll: 6400 });
  assert.equal(parkview.houseOverhead, 8446);
  assert.equal(parkview.netAfterHouse, 14920);
  assert.equal(parkview.pctOfRevenue, 36.21);
  assert.equal(parkview.beforePayroll, false);
  assert.equal(parkview.netAfterHouse, 23366 - 8446);

  const zeroRevenue = houseAllocation({ contracted: 0, grossProfit: -40, inHousePayroll: 15 });
  assert.equal(zeroRevenue.houseOverhead, 0);
  assert.equal(zeroRevenue.netAfterHouse, -55);
  assert.equal(zeroRevenue.pctOfRevenue, 0);
  assert.equal(zeroRevenue.beforePayroll, false);

  const zeroAndPending = houseAllocation({ contracted: 0, grossProfit: 0, inHousePayroll: null });
  assert.equal(zeroAndPending.houseOverhead, 0);
  assert.equal(zeroAndPending.netAfterHouse, 0);
  assert.equal(zeroAndPending.pctOfRevenue, 0);
  assert.equal(zeroAndPending.beforePayroll, true);

  const pending = houseAllocation({ contracted: 24500, grossProfit: 24500, inHousePayroll: null });
  assert.equal(pending.houseOverhead, 5022.5);
  assert.equal(pending.netAfterHouse, 19477.5);
  assert.equal(pending.pctOfRevenue, 79.5);
  assert.equal(pending.beforePayroll, true);

  const knownZeroPayroll = houseAllocation({ contracted: 24500, grossProfit: 24500, inHousePayroll: 0 });
  assert.equal(knownZeroPayroll.netAfterHouse, 19477.5);
  assert.equal(knownZeroPayroll.beforePayroll, false);

  const record = parseProjectPl(eventFixture);
  assert.equal(JSON.stringify(record).includes("houseOverhead"), false);
  assert.deepEqual(Object.keys(record.totals).sort(), ["directCosts", "grossProfit", "marginPct", "netAfterPayroll"]);
  const indexWithField = structuredClone(indexFixture) as { events: Record<string, unknown>[] };
  indexWithField.events[0].houseOverhead = 8446;
  assert.throws(() => parseProjectPlIndex(indexWithField), /unknown field/);

  const index = parseProjectPlIndex(indexFixture);
  const rollup = rollupTotals(index.events);
  assert.equal(rollup.houseOverhead, 13468.5);
  assert.equal(rollup.netAfterHouse, 14920);
  assert.equal(rollup.netAfterHouseBeforePayroll, 19477.5);
  assert.equal(rollup.payrollKnown.count, 1);
  assert.equal(rollup.payrollKnown.houseOverhead, 8446);
  assert.equal(rollup.payrollKnown.netAfterHouse, 14920);
  assert.equal(rollup.payrollKnown.revenue, 41200);
  assert.equal(rollup.fullyTracked.houseOverhead, 8446);
  assert.equal(rollup.fullyTracked.netAfterHouse, 14920);
  assert.equal(rollup.fullyTracked.netAfterHouseBeforePayroll, null);
  assert.equal(houseRollupDisplay(rollup), null);
  assert.deepEqual(houseRollupDisplay(rollup.fullyTracked), {
    amount: 14920,
    pctOfRevenue: 36.21,
    beforePayroll: false,
  });

  const pennies = rollupTotals([
    summary({ lassoEventId: "1", revenue: 0.03, grossProfit: 0.03, inHousePayroll: 0, netAfterPayroll: 0.03 }),
    summary({ lassoEventId: "2", revenue: 0.03, grossProfit: 0.03, inHousePayroll: 0, netAfterPayroll: 0.03 }),
  ]);
  assert.equal(houseOverhead(0.03), 0.01);
  assert.equal(pennies.houseOverhead, 0.02);
  assert.notEqual(pennies.houseOverhead, houseOverhead(0.06));
  assert.equal(pennies.pendingPayrollCount, 0);
  assert.equal(pennies.netAfterHouseBeforePayroll, null);
  assert.deepEqual(houseRollupDisplay(pennies), {
    amount: 0.04,
    pctOfRevenue: 66.67,
    beforePayroll: false,
  });

  const allPending = rollupTotals([
    summary({ lassoEventId: "3", revenue: 1000, directCosts: 100, grossProfit: 900, inHousePayroll: null, netAfterPayroll: null, costCoverage: "none" }),
    summary({ lassoEventId: "4", revenue: 0, directCosts: 10, grossProfit: -10, inHousePayroll: null, netAfterPayroll: null }),
  ]);
  assert.equal(allPending.houseOverhead, 205);
  assert.equal(allPending.netAfterHouse, null);
  assert.equal(allPending.netAfterHouseBeforePayroll, 685);
  assert.equal(allPending.payrollKnown.count, 0);
  assert.equal(allPending.payrollKnown.houseOverhead, 0);
  assert.equal(allPending.payrollKnown.netAfterHouse, null);
  assert.deepEqual(houseRollupDisplay(allPending), {
    amount: 685,
    pctOfRevenue: 68.5,
    beforePayroll: true,
  });

  const known = rollupTotals([
    summary({ lassoEventId: "5", revenue: 1000, directCosts: 100, grossProfit: 900, inHousePayroll: 50, netAfterPayroll: 850 }),
    summary({ lassoEventId: "6", revenue: 200, grossProfit: 200, inHousePayroll: 0, netAfterPayroll: 200 }),
  ]);
  assert.equal(known.houseOverhead, 246);
  assert.equal(known.netAfterHouse, 804);
  assert.equal(known.netAfterHouseBeforePayroll, null);
  assert.equal(known.payrollKnown.count, 2);
  assert.deepEqual(houseRollupDisplay(known), {
    amount: 804,
    pctOfRevenue: 67,
    beforePayroll: false,
  });
  assert.equal(houseRollupDisplay(rollupTotals([])), null);
});
