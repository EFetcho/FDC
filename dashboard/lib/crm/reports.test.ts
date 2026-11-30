import assert from "node:assert/strict";
import test from "node:test";
import { buildReport, formatPct, inReportRange } from "./reports.ts";
import { buildSeed } from "./seed.ts";
import { LOST_REASONS } from "./types.ts";

const today = "2026-11-30";

test("timeframe windows stay inside the requested dates", () => {
  assert.equal(inReportRange("2026-11-01", today, "30"), true);
  assert.equal(inReportRange("2026-10-01", today, "30"), false);
  assert.equal(inReportRange("2026-09-15", today, "90"), true);
  assert.equal(inReportRange("2026-01-12", today, "ytd"), true);
  assert.equal(inReportRange("2025-12-01", today, "ytd"), false);
  assert.equal(inReportRange("2025-12-01", today, "all"), true);
  assert.equal(formatPct(50), "50%");
  assert.equal(formatPct(12.34), "12.3%");
  assert.equal(formatPct(null), "—");
});

test("sample reports stay populated for every timeframe", () => {
  const db = buildSeed(today);
  for (const range of ["30", "90", "ytd", "all"] as const) {
    const report = buildReport(db.deals, db.team, today, range);
    assert.ok(report.kpis.wonCount >= 1, range);
    assert.ok(report.kpis.lostCount >= 1, range);
    assert.ok(report.kpis.winRate != null && report.kpis.winRate > 0 && report.kpis.winRate < 100, range);
    assert.ok(report.kpis.openPipeline > 0, range);
    assert.ok(report.kpis.coverage != null && report.kpis.coverage > 0 && report.kpis.coverage < 100, range);
    assert.ok(report.kpis.avgDeal != null && report.kpis.avgDeal > 0, range);
    assert.ok(report.kpis.avgCycle != null && report.kpis.avgCycle > 0, range);
    assert.ok(report.kpis.repeatShare != null, range);
    assert.ok(report.funnel.filter((row) => row.count > 0).length >= 3, range);
    assert.ok(report.months.some((month) => month.won > 0), range);
    assert.ok(report.sources.length >= 3, range);
    assert.ok(report.reps.length >= 1, range);
    assert.ok(report.lost.length >= 1, range);
    const first = report.funnel[0];
    const next = report.funnel[1];
    assert.equal(first.conversion, null);
    if (next.conversion != null) assert.ok(next.conversion <= 100);
  }
  const all = buildReport(db.deals, db.team, today, "all");
  for (const reason of LOST_REASONS) assert.equal(all.lost.some((row) => row.reason === reason), true, reason);
  assert.ok(all.months.filter((month) => month.won > 0).length >= 4);
  const eric = buildReport(db.deals, db.team, today, "all", "fetcho@fdcav.com");
  assert.ok(eric.reps.every((rep) => rep.email === "fetcho@fdcav.com"));
  assert.ok(eric.kpis.wonCount < all.kpis.wonCount);
});
