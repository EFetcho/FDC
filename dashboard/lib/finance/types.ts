/** Company books are monthly. Quarters and year-to-date are added up from these months. */
export const FINANCE_REDIS_KEY = "finance:snapshot:v1";

export const DIVISIONS = [
  "FDC Emergency Services",
  "FDC Emergency Vinyl Co",
  "FDC Event Technology",
] as const;

export const UNASSIGNED = "Unassigned";

export type DivisionName = (typeof DIVISIONS)[number] | typeof UNASSIGNED;

export type MonthKey = string;

export type CompanyMonth = {
  income: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netIncome: number;
};

/** Cost fields are omitted when QuickBooks has not tagged them to the division. */
export type DivisionMonth = {
  revenue: number;
  cogs?: number;
  expenses?: number;
  netIncome?: number;
};

export type FinanceSnapshot = {
  generatedAt: string;
  source: string;
  currency: "USD";
  periods: MonthKey[];
  company: Record<MonthKey, CompanyMonth>;
  divisions: Partial<Record<DivisionName, Record<MonthKey, DivisionMonth>>>;
  notes: string[];
};
