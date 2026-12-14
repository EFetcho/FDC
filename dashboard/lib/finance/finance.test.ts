import assert from "node:assert/strict";
import test from "node:test";
import fixture from "../../fixtures/finance-snapshot.json" with { type: "json" };
import { bearerMatches } from "../crm/slack.ts";
import { canViewFinancials, financeDenialPath, financeHttpStatus, isFinanceOwner } from "./access.ts";
import { crmNavLinks } from "./nav.ts";
import { parseFinanceSnapshot } from "./parse.ts";
import { buildFinanceView, grossMargin, monthLabel, shiftMonth } from "./rollup.ts";
import { sampleAfterStoreError, usesSampleSnapshot } from "./snapshot.ts";
import { DIVISIONS, UNASSIGNED } from "./types.ts";

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

const snapshot = parseFinanceSnapshot(fixture);

test("the sample snapshot uses the division names and no graphics label", () => {
  assert.deepEqual(DIVISIONS, ["FDC Emergency Services", "FDC Emergency Vinyl Co", "FDC Event Technology"]);
  assert.equal(JSON.stringify(fixture).includes("Graphics"), false);
  assert.deepEqual(Object.keys(snapshot.divisions), [...DIVISIONS, UNASSIGNED]);
  assert.equal(snapshot.currency, "USD");
  assert.equal(snapshot.periods[0], "2025-01");
  assert.equal(snapshot.periods.at(-1), "2026-11");
  assert.equal(snapshot.company["2025-01"].netIncome < 0, true);
  assert.equal(snapshot.divisions["FDC Emergency Vinyl Co"]?.["2026-01"].cogs, undefined);
  assert.ok(snapshot.divisions["FDC Event Technology"]?.["2026-01"].cogs);
  for (const month of snapshot.periods) {
    const company = snapshot.company[month];
    const revenue = DIVISIONS.concat(UNASSIGNED).reduce((sum, name) => sum + (snapshot.divisions[name]?.[month].revenue ?? 0), 0);
    assert.equal(revenue, company.income, month);
    assert.equal(company.grossProfit, company.income - company.cogs, month);
    assert.equal(company.netIncome, company.grossProfit - company.expenses, month);
  }
});

test("quarters and year-to-date are summed from months", () => {
  const quarter = buildFinanceView(snapshot, { grain: "quarter", year: 2026, quarter: 1 });
  assert.deepEqual(quarter.focus.months, ["2026-01", "2026-02", "2026-03"]);
  const income = ["2026-01", "2026-02", "2026-03"].reduce((sum, month) => sum + snapshot.company[month].income, 0);
  assert.equal(quarter.focus.company.income, income);
  assert.equal(quarter.prior?.key, "2025-Q4");
  assert.deepEqual(quarter.prior?.months, ["2025-10", "2025-11", "2025-12"]);
  assert.deepEqual(quarter.priorYear?.months, ["2025-01", "2025-02", "2025-03"]);

  const partial = buildFinanceView(snapshot, { grain: "quarter", year: 2026, quarter: 4 });
  assert.deepEqual(partial.focus.months, ["2026-10", "2026-11"]);
  assert.deepEqual(partial.priorYear?.months, ["2025-10", "2025-11"]);
  assert.equal(partial.priorYear?.months.includes("2025-12"), false);

  const ytd = buildFinanceView(snapshot, { grain: "year", year: 2026 });
  assert.equal(ytd.focus.label, "2026 YTD");
  assert.equal(ytd.focus.months.length, 11);
  assert.equal(ytd.series.find((bucket) => bucket.key === "2025")?.months.length, 12);
  assert.equal(ytd.prior?.months.length, 11);
  assert.equal(ytd.prior?.months.includes("2025-12"), false);
  assert.equal(ytd.priorYear, null);
  const ytdIncome = ytd.focus.months.reduce((sum, month) => sum + snapshot.company[month].income, 0);
  assert.equal(ytd.focus.company.income, ytdIncome);

  const november = buildFinanceView(snapshot, { grain: "month", year: 2026, month: 11 });
  assert.equal(november.focus.key, "2026-11");
  assert.equal(november.prior?.key, "2026-10");
  assert.equal(november.priorYear?.key, "2025-11");
  assert.equal(monthLabel("2026-11"), "Nov 2026");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");

  const first = buildFinanceView(snapshot, { grain: "month", year: 2025, month: 1 });
  assert.equal(first.prior, null);
  assert.equal(first.priorYear, null);
  assert.equal(grossMargin(first.focus.company) != null, true);
});

test("missing division costs stay missing and a revenue gap is visible", () => {
  const view = buildFinanceView(snapshot, { grain: "quarter", year: 2026, quarter: 1 });
  const vinyl = view.focus.divisions["FDC Emergency Vinyl Co"];
  const av = view.focus.divisions["FDC Event Technology"];
  assert.equal(vinyl.hasCosts, false);
  assert.equal(vinyl.cogs, undefined);
  assert.equal(av.hasCosts, true);
  assert.equal(av.costsPartial, false);
  assert.equal(view.anyDivisionCosts, true);
  assert.equal(view.revenueGap, false);

  const june = buildFinanceView(snapshot, { grain: "quarter", year: 2026, quarter: 2 });
  assert.equal(june.focus.divisions["FDC Emergency Services"].costsPartial, true);

  const gap = parseFinanceSnapshot({
    ...snapshot,
    company: {
      ...snapshot.company,
      "2026-11": { ...snapshot.company["2026-11"], income: snapshot.company["2026-11"].income + 500 },
    },
  });
  const gapped = buildFinanceView(gap, { grain: "month", year: 2026, month: 11 });
  assert.equal(gapped.focus.revenueGap, 500);
  assert.equal(gapped.revenueGap, true);
});

test("the parser rejects a snapshot the job should fix", () => {
  assert.throws(() => parseFinanceSnapshot({ ...snapshot, currency: "EUR" }), /USD/);
  assert.throws(() => parseFinanceSnapshot({
    ...snapshot,
    divisions: { ...snapshot.divisions, "FDC Graphics": snapshot.divisions["FDC Emergency Vinyl Co"] },
  }), /Unknown division/);
  const broken = structuredClone(snapshot);
  delete broken.divisions["FDC Emergency Vinyl Co"]["2026-04"].revenue;
  assert.throws(() => parseFinanceSnapshot(broken), /revenue/);
  const text = structuredClone(snapshot);
  text.company["2026-04"].income = "100";
  assert.throws(() => parseFinanceSnapshot(text), /number/);
  assert.throws(() => parseFinanceSnapshot({ ...snapshot, periods: ["2026-13"] }), /YYYY-MM/);
  const cents = structuredClone(snapshot);
  cents.company["2026-04"].cogs = 10.129;
  assert.equal(parseFinanceSnapshot(cents).company["2026-04"].cogs, 10.13);
  const unordered = structuredClone(snapshot);
  unordered.periods.reverse();
  assert.deepEqual(parseFinanceSnapshot(unordered).periods, snapshot.periods);
});

test("only the owner can see financials, and the nav link stays hidden for everyone else", () => {
  const previousAdmins = process.env.CRM_ADMIN_EMAILS;
  const previousDemo = process.env.DEMO_MODE;
  delete process.env.CRM_ADMIN_EMAILS;
  delete process.env.DEMO_MODE;

  assert.equal(isFinanceOwner("Fetcho@Fdcav.com"), false);
  assert.equal(isFinanceOwner("fetcho@firstduecom.com"), true);
  assert.equal(canViewFinancials({ email: "fetcho@fdcav.com", role: "ADMIN" }), false);
  assert.equal(canViewFinancials({ email: "fetcho@fdcav.com", role: "SALES" }), false);
  assert.equal(canViewFinancials({ email: "fetcho@firstduecom.com", role: "owner" }), true);
  assert.equal(canViewFinancials({ email: "fetcho@firstduecom.com", role: "SALES" }), true);
  assert.equal(canViewFinancials({ email: "jordan.hale@fdcav.com", role: "SALES" }), false);
  assert.equal(canViewFinancials({ email: "jordan.hale@fdcav.com", role: "ADMIN" }), false);
  assert.equal(canViewFinancials({ email: "demo@fdcav.com", role: "owner", demo: true }), false);
  assert.equal(financeHttpStatus(null), 401);
  assert.equal(financeHttpStatus({ email: "jordan.hale@fdcav.com", role: "SALES" }), 403);
  assert.equal(financeHttpStatus({ email: "jordan.hale@fdcav.com", role: "ADMIN" }), 403);
  assert.equal(financeHttpStatus({ email: "fetcho@firstduecom.com", role: "ADMIN" }), 200);
  assert.equal(financeHttpStatus({ email: "fetcho@fdcav.com", role: "ADMIN" }), 403);
  assert.equal(financeDenialPath("crm"), "/crm");
  assert.equal(financeDenialPath("ops"), "/");

  const salesNav = crmNavLinks({ role: "SALES", showFinance: false });
  assert.equal(salesNav.some((link) => link.id === "financials"), false);
  assert.equal(salesNav.some((link) => link.id === "settings"), false);

  const otherAdminNav = crmNavLinks({ role: "ADMIN", showFinance: false });
  assert.equal(otherAdminNav.some((link) => link.id === "financials"), false);
  assert.equal(otherAdminNav.some((link) => link.id === "activity"), true);

  const ownerNav = crmNavLinks({ role: "ADMIN", showFinance: true });
  assert.equal(ownerNav.find((link) => link.id === "financials")?.href, "/financials");
  assert.equal(ownerNav.find((link) => link.id === "financials")?.label, "Financials");

  process.env.CRM_ADMIN_EMAILS = "partner@fdcav.com";
  assert.equal(canViewFinancials({ email: "fetcho@fdcav.com", role: "ADMIN" }), false);
  assert.equal(canViewFinancials({ email: "partner@fdcav.com", role: "SALES" }), true);

  process.env.DEMO_MODE = "true";
  assert.equal(canViewFinancials({ email: "demo@fdcav.com", role: "owner", demo: true }), true);
  assert.equal(canViewFinancials({ email: "jordan.hale@fdcav.com", role: "SALES", demo: true }), false);

  restoreEnv("CRM_ADMIN_EMAILS", previousAdmins);
  restoreEnv("DEMO_MODE", previousDemo);
});

test("the sample file is for local dev and DEMO_MODE, not a production empty store", () => {
  assert.equal(usesSampleSnapshot(true, { demo: true, production: true }), false);
  assert.equal(usesSampleSnapshot(false, { demo: true, production: true }), true);
  assert.equal(usesSampleSnapshot(false, { demo: false, production: false }), true);
  assert.equal(usesSampleSnapshot(false, { demo: false, production: true }), false);
  assert.equal(sampleAfterStoreError({ demo: true, production: true }), true);
  assert.equal(sampleAfterStoreError({ demo: false, production: false }), true);
  assert.equal(sampleAfterStoreError({ demo: false, production: true }), false);
});

test("the ingest token must match the bearer secret", () => {
  const secret = "finance-ingest-test-token";
  assert.equal(bearerMatches(`Bearer ${secret}`, secret), true);
  assert.equal(bearerMatches("Bearer wrong-token", secret), false);
  assert.equal(bearerMatches(null, undefined), false);
  assert.equal(bearerMatches("Bearer ", ""), false);
});
