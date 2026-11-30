import { dateKey, diffDays } from "../time";
import { isOpenStage, STAGE_WEIGHT } from "./status";
import type { Deal, LeadSource, LostReason, Stage, TeamMember } from "./types";
import { LEAD_SOURCES, LOST_REASONS, STAGES } from "./types";

export const REPORT_RANGES = [
  { id: "30", label: "Last 30 days" },
  { id: "90", label: "Last 90 days" },
  { id: "ytd", label: "YTD" },
  { id: "all", label: "All time" },
] as const;

export type ReportRange = (typeof REPORT_RANGES)[number]["id"];

const FUNNEL: Stage[] = ["New Lead", "Contacted", "Discovery / Site Visit", "Quote Sent", "Negotiating", "Won"];

export type ReportKpis = {
  winRate: number | null;
  wonCount: number;
  lostCount: number;
  coverage: number | null;
  openPipeline: number;
  weighted: number;
  avgDeal: number | null;
  avgCycle: number | null;
  repeatShare: number | null;
  repeatRevenueShare: number | null;
};

export type FunnelRow = { stage: Stage; count: number; value: number; reached: number; conversion: number | null };
export type MonthRow = { key: string; label: string; won: number; weighted: number; open: number };
export type SourceRow = {
  source: LeadSource;
  leads: number;
  leadPct: number;
  wonRevenue: number;
  wonRevenuePct: number;
  winRate: number | null;
};
export type RepRow = {
  email: string;
  name: string;
  owned: number;
  won: number;
  lost: number;
  winRate: number | null;
  openValue: number;
  wonValue: number;
};
export type LostRow = { reason: LostReason; count: number; value: number; pct: number };

export type SalesReport = {
  kpis: ReportKpis;
  funnel: FunnelRow[];
  months: MonthRow[];
  sources: SourceRow[];
  reps: RepRow[];
  lost: LostRow[];
};

export function reportDate(deal: Deal): string {
  if (deal.stage === "Won" && deal.wonAt) return deal.wonAt;
  const created = dateKey(new Date(deal.createdAt));
  return /^\d{4}-\d{2}-\d{2}$/.test(created) ? created : deal.eventStart;
}

export function inReportRange(date: string, today: string, range: ReportRange): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (range === "all") return true;
  if (date > today) return false;
  if (range === "ytd") return date.slice(0, 4) === today.slice(0, 4);
  const window = range === "30" ? 30 : 90;
  return diffDays(today, date) <= window;
}

function pct(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return (part / whole) * 100;
}

function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

export function buildReport(deals: Deal[], team: TeamMember[], today: string, range: ReportRange, ownerEmail = ""): SalesReport {
  const rows = deals.filter((deal) => {
    if (ownerEmail && deal.ownerEmail !== ownerEmail) return false;
    return inReportRange(reportDate(deal), today, range);
  });
  const won = rows.filter((deal) => deal.stage === "Won");
  const lost = rows.filter((deal) => deal.stage === "Lost");
  const open = rows.filter((deal) => isOpenStage(deal.stage));
  const openPipeline = open.reduce((sum, deal) => sum + deal.value, 0);
  const weighted = Math.round(open.reduce((sum, deal) => sum + deal.value * STAGE_WEIGHT[deal.stage], 0));
  const wonValue = won.reduce((sum, deal) => sum + deal.value, 0);
  const repeatWon = won.filter((deal) => deal.repeatClient);
  const cycles = won
    .map((deal) => {
      if (!deal.wonAt) return null;
      const start = dateKey(new Date(deal.createdAt));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
      const days = diffDays(deal.wonAt, start);
      return days >= 0 ? days : null;
    })
    .filter((days): days is number => days != null);

  const kpis: ReportKpis = {
    winRate: pct(won.length, won.length + lost.length),
    wonCount: won.length,
    lostCount: lost.length,
    coverage: pct(weighted, openPipeline),
    openPipeline,
    weighted,
    avgDeal: won.length ? wonValue / won.length : null,
    avgCycle: cycles.length ? cycles.reduce((sum, days) => sum + days, 0) / cycles.length : null,
    repeatShare: pct(repeatWon.length, won.length),
    repeatRevenueShare: pct(
      repeatWon.reduce((sum, deal) => sum + deal.value, 0),
      wonValue,
    ),
  };

  const funnelStages = FUNNEL;
  const reached = (stage: Stage) => {
    const index = funnelStages.indexOf(stage);
    return rows.filter((deal) => {
      if (deal.stage === "Lost") return false;
      if (deal.stage === "Nurture") return index === 0;
      const at = funnelStages.indexOf(deal.stage);
      return at >= index;
    });
  };
  const funnel: FunnelRow[] = funnelStages.map((stage, index) => {
    const here = rows.filter((deal) => deal.stage === stage);
    const gotHere = reached(stage).length;
    const previous = index === 0 ? null : reached(funnelStages[index - 1]).length;
    return {
      stage,
      count: here.length,
      value: here.reduce((sum, deal) => sum + deal.value, 0),
      reached: gotHere,
      conversion: previous == null ? null : pct(gotHere, previous),
    };
  });
  const nurture = rows.filter((deal) => deal.stage === "Nurture");
  funnel.push({
    stage: "Nurture",
    count: nurture.length,
    value: nurture.reduce((sum, deal) => sum + deal.value, 0),
    reached: nurture.length,
    conversion: null,
  });

  const monthMap = new Map<string, MonthRow>();
  for (const deal of rows) {
    const key = deal.eventStart.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    const row = monthMap.get(key) ?? { key, label: monthLabel(key), won: 0, weighted: 0, open: 0 };
    if (deal.stage === "Won") row.won += deal.value;
    else if (isOpenStage(deal.stage)) {
      row.open += deal.value;
      row.weighted += deal.value * STAGE_WEIGHT[deal.stage];
    }
    monthMap.set(key, row);
  }
  const months = [...monthMap.values()]
    .map((row) => ({ ...row, weighted: Math.round(row.weighted) }))
    .sort((a, b) => a.key.localeCompare(b.key));

  const sources: SourceRow[] = LEAD_SOURCES.map((source) => {
    const mine = rows.filter((deal) => deal.source === source);
    const sourceWon = mine.filter((deal) => deal.stage === "Won");
    const sourceLost = mine.filter((deal) => deal.stage === "Lost");
    const revenue = sourceWon.reduce((sum, deal) => sum + deal.value, 0);
    return {
      source,
      leads: mine.length,
      leadPct: pct(mine.length, rows.length) ?? 0,
      wonRevenue: revenue,
      wonRevenuePct: pct(revenue, wonValue) ?? 0,
      winRate: pct(sourceWon.length, sourceWon.length + sourceLost.length),
    };
  }).filter((row) => row.leads > 0);

  const names = new Map(team.map((person) => [person.email, person.name]));
  const owners = [...new Set(rows.map((deal) => deal.ownerEmail))];
  const reps: RepRow[] = owners
    .map((email) => {
      const mine = rows.filter((deal) => deal.ownerEmail === email);
      const repWon = mine.filter((deal) => deal.stage === "Won");
      const repLost = mine.filter((deal) => deal.stage === "Lost");
      return {
        email,
        name: names.get(email) || email,
        owned: mine.length,
        won: repWon.length,
        lost: repLost.length,
        winRate: pct(repWon.length, repWon.length + repLost.length),
        openValue: mine.filter((deal) => isOpenStage(deal.stage)).reduce((sum, deal) => sum + deal.value, 0),
        wonValue: repWon.reduce((sum, deal) => sum + deal.value, 0),
      };
    })
    .sort((a, b) => b.wonValue + b.openValue - (a.wonValue + a.openValue));

  const lostRows: LostRow[] = LOST_REASONS.map((reason) => {
    const mine = lost.filter((deal) => deal.lostReason === reason);
    return {
      reason,
      count: mine.length,
      value: mine.reduce((sum, deal) => sum + deal.value, 0),
      pct: pct(mine.length, lost.length) ?? 0,
    };
  }).filter((row) => row.count > 0);

  return { kpis, funnel, months, sources, reps, lost: lostRows };
}

export function formatPct(value: number | null): string {
  if (value == null || Number.isNaN(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export { STAGES };
