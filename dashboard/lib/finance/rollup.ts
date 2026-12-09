import { formatUpdated, TIME_ZONE } from "../time";
import { DIVISIONS, UNASSIGNED, type CompanyMonth, type DivisionMonth, type FinanceSnapshot } from "./types";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type Grain = "month" | "quarter" | "year";

export type DivisionRollup = {
  revenue: number;
  cogs?: number;
  expenses?: number;
  netIncome?: number;
  hasCosts: boolean;
  costsPartial: boolean;
};

export type FinanceBucket = {
  key: string;
  label: string;
  months: string[];
  company: CompanyMonth;
  divisions: Record<string, DivisionRollup>;
  revenueGap: number;
};

export type FinanceQuery = {
  grain?: Grain;
  year?: number;
  month?: number;
  quarter?: number;
};

export type FinanceView = {
  grain: Grain;
  year: number;
  years: number[];
  monthsInYear: number[];
  quartersInYear: number[];
  month: number;
  quarter: number;
  series: FinanceBucket[];
  focus: FinanceBucket;
  prior: FinanceBucket | null;
  priorYear: FinanceBucket | null;
  divisionOrder: string[];
  anyDivisionCosts: boolean;
  partialDivisionCosts: boolean;
  revenueGap: boolean;
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function yearOf(key: string): number {
  return Number(key.slice(0, 4));
}

export function monthOf(key: string): number {
  return Number(key.slice(5, 7));
}

export function quarterOf(month: number): 1 | 2 | 3 | 4 {
  return (Math.ceil(month / 3) || 1) as 1 | 2 | 3 | 4;
}

export function shiftMonth(key: string, delta: number): string {
  const index = yearOf(key) * 12 + (monthOf(key) - 1) + delta;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function monthLabel(key: string): string {
  return `${MONTH_NAMES[monthOf(key) - 1]} ${yearOf(key)}`;
}

export function formatAsOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
  return `${day}, ${formatUpdated(date)} ET`;
}

export function grossMargin(company: CompanyMonth): number | null {
  if (company.income === 0) return null;
  return (company.grossProfit / company.income) * 100;
}

export function divisionNames(snapshot: FinanceSnapshot): string[] {
  const names: string[] = [...DIVISIONS];
  if (snapshot.divisions[UNASSIGNED]) names.push(UNASSIGNED);
  return names;
}

function emptyCompany(): CompanyMonth {
  return { income: 0, cogs: 0, grossProfit: 0, expenses: 0, netIncome: 0 };
}

function rollCompany(rows: CompanyMonth[]): CompanyMonth {
  return rows.reduce(
    (sum, row) => ({
      income: round2(sum.income + row.income),
      cogs: round2(sum.cogs + row.cogs),
      grossProfit: round2(sum.grossProfit + row.grossProfit),
      expenses: round2(sum.expenses + row.expenses),
      netIncome: round2(sum.netIncome + row.netIncome),
    }),
    emptyCompany(),
  );
}

function rollDivision(entries: (DivisionMonth | undefined)[]): DivisionRollup {
  let revenue = 0;
  let cogs = 0;
  let expenses = 0;
  let netIncome = 0;
  let sawCogs = false;
  let sawExpenses = false;
  let sawNet = false;
  let monthsWithCosts = 0;
  for (const entry of entries) {
    if (!entry) continue;
    revenue = round2(revenue + entry.revenue);
    if (entry.cogs != null || entry.expenses != null || entry.netIncome != null) monthsWithCosts += 1;
    if (entry.cogs != null) {
      sawCogs = true;
      cogs = round2(cogs + entry.cogs);
    }
    if (entry.expenses != null) {
      sawExpenses = true;
      expenses = round2(expenses + entry.expenses);
    }
    if (entry.netIncome != null) {
      sawNet = true;
      netIncome = round2(netIncome + entry.netIncome);
    }
  }
  const rollup: DivisionRollup = {
    revenue,
    hasCosts: monthsWithCosts > 0,
    costsPartial: monthsWithCosts > 0 && monthsWithCosts < entries.length,
  };
  if (sawCogs) rollup.cogs = cogs;
  if (sawExpenses) rollup.expenses = expenses;
  if (sawNet) rollup.netIncome = netIncome;
  return rollup;
}

function yearLabel(year: number, count: number): string {
  return count >= 12 ? String(year) : `${year} YTD`;
}

function spanLabel(months: string[]): string {
  if (months.length === 0) return "";
  if (months.length === 1) return monthLabel(months[0]);
  const first = MONTH_NAMES[monthOf(months[0]) - 1];
  const last = MONTH_NAMES[monthOf(months[months.length - 1]) - 1];
  const year = yearOf(months[0]);
  if (months.every((month) => yearOf(month) === year)) return `${first}–${last} ${year}`;
  return `${monthLabel(months[0])}–${monthLabel(months[months.length - 1])}`;
}

function monthsInYear(snapshot: FinanceSnapshot, year: number): string[] {
  return snapshot.periods.filter((key) => yearOf(key) === year);
}

function monthsInQuarter(snapshot: FinanceSnapshot, year: number, quarter: number): string[] {
  const start = (quarter - 1) * 3 + 1;
  return [0, 1, 2]
    .map((offset) => `${year}-${String(start + offset).padStart(2, "0")}`)
    .filter((key) => snapshot.periods.includes(key));
}

function makeBucket(snapshot: FinanceSnapshot, months: string[], key: string, label: string, order: string[]): FinanceBucket {
  const company = rollCompany(months.map((month) => snapshot.company[month]));
  const divisions: Record<string, DivisionRollup> = {};
  for (const name of order) {
    const rows = snapshot.divisions[name as keyof FinanceSnapshot["divisions"]];
    divisions[name] = rollDivision(months.map((month) => rows?.[month]));
  }
  const divisionRevenue = order.reduce((sum, name) => round2(sum + divisions[name].revenue), 0);
  return {
    key,
    label,
    months,
    company,
    divisions,
    revenueGap: round2(company.income - divisionRevenue),
  };
}

export function buildFinanceView(snapshot: FinanceSnapshot, query: FinanceQuery = {}): FinanceView {
  const years = [...new Set(snapshot.periods.map(yearOf))].sort((a, b) => a - b);
  const latest = snapshot.periods[snapshot.periods.length - 1];
  const year = query.year != null && years.includes(query.year) ? query.year : yearOf(latest);
  const yearMonths = monthsInYear(snapshot, year);
  const monthsInYearNums = yearMonths.map(monthOf);
  const month = query.month != null && monthsInYearNums.includes(query.month) ? query.month : monthsInYearNums[monthsInYearNums.length - 1];
  const quartersInYear = [...new Set(monthsInYearNums.map(quarterOf))].sort((a, b) => a - b);
  const quarter = query.quarter != null && quartersInYear.includes(query.quarter as 1 | 2 | 3 | 4)
    ? (query.quarter as 1 | 2 | 3 | 4)
    : quarterOf(month);
  const grain: Grain = query.grain === "quarter" || query.grain === "year" ? query.grain : "month";
  const divisionOrder = divisionNames(snapshot);

  let series: FinanceBucket[];
  if (grain === "month") {
    series = yearMonths.map((key) => makeBucket(snapshot, [key], key, monthLabel(key), divisionOrder));
  } else if (grain === "quarter") {
    series = quartersInYear.map((item) => {
      const months = monthsInQuarter(snapshot, year, item);
      return makeBucket(snapshot, months, `${year}-Q${item}`, `Q${item} ${year}`, divisionOrder);
    });
  } else {
    series = years.map((item) => {
      const months = monthsInYear(snapshot, item);
      return makeBucket(snapshot, months, String(item), yearLabel(item, months.length), divisionOrder);
    });
  }

  const focusMonths = grain === "month"
    ? [`${year}-${String(month).padStart(2, "0")}`]
    : grain === "quarter"
      ? monthsInQuarter(snapshot, year, quarter)
      : yearMonths;
  const focusKey = grain === "month" ? focusMonths[0] : grain === "quarter" ? `${year}-Q${quarter}` : String(year);
  const focusLabel = grain === "month" ? monthLabel(focusMonths[0]) : grain === "quarter" ? `Q${quarter} ${year}` : yearLabel(year, focusMonths.length);
  const focus = makeBucket(snapshot, focusMonths, focusKey, focusLabel, divisionOrder);

  let prior: FinanceBucket | null = null;
  if (grain === "month") {
    const prev = shiftMonth(focusMonths[0], -1);
    if (snapshot.periods.includes(prev)) prior = makeBucket(snapshot, [prev], prev, monthLabel(prev), divisionOrder);
  } else if (grain === "quarter") {
    const prevQuarter = quarter === 1 ? 4 : ((quarter - 1) as 1 | 2 | 3 | 4);
    const prevYear = quarter === 1 ? year - 1 : year;
    const months = monthsInQuarter(snapshot, prevYear, prevQuarter);
    if (months.length > 0) prior = makeBucket(snapshot, months, `${prevYear}-Q${prevQuarter}`, `Q${prevQuarter} ${prevYear}`, divisionOrder);
  } else {
    const aligned = yearMonths.map((item) => `${year - 1}-${item.slice(5)}`).filter((item) => snapshot.periods.includes(item));
    if (aligned.length > 0) prior = makeBucket(snapshot, aligned, `${year - 1}-aligned`, spanLabel(aligned), divisionOrder);
  }

  let priorYear: FinanceBucket | null = null;
  if (grain === "month") {
    const prev = shiftMonth(focusMonths[0], -12);
    if (snapshot.periods.includes(prev)) priorYear = makeBucket(snapshot, [prev], prev, monthLabel(prev), divisionOrder);
  } else if (grain === "quarter") {
    const aligned = focusMonths.map((item) => `${year - 1}-${item.slice(5)}`).filter((item) => snapshot.periods.includes(item));
    if (aligned.length > 0) priorYear = makeBucket(snapshot, aligned, `${year - 1}-Q${quarter}`, `Q${quarter} ${year - 1}`, divisionOrder);
  }

  const anyDivisionCosts = series.some((bucket) => divisionOrder.some((name) => bucket.divisions[name]?.hasCosts));
  const partialDivisionCosts = series.some((bucket) => divisionOrder.some((name) => bucket.divisions[name]?.costsPartial));
  const revenueGap = series.some((bucket) => Math.abs(bucket.revenueGap) >= 1) || Math.abs(focus.revenueGap) >= 1;

  return {
    grain,
    year,
    years,
    monthsInYear: monthsInYearNums,
    quartersInYear,
    month,
    quarter,
    series,
    focus,
    prior,
    priorYear,
    divisionOrder,
    anyDivisionCosts,
    partialDivisionCosts,
    revenueGap,
  };
}
