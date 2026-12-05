import { UserFacingError } from "../errors";
import { DIVISIONS, UNASSIGNED, type CompanyMonth, type DivisionMonth, type DivisionName, type FinanceSnapshot } from "./types";

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TOP_FIELDS = ["generatedAt", "source", "currency", "periods", "company", "divisions", "notes"];
const COMPANY_FIELDS = ["income", "cogs", "grossProfit", "expenses", "netIncome"];
const DIVISION_FIELDS = ["revenue", "cogs", "expenses", "netIncome"];
const ALLOWED_DIVISIONS = new Set<string>([...DIVISIONS, UNASSIGNED]);
const MONEY_LIMIT = 1_000_000_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function assertOnly(record: Record<string, unknown>, allowed: string[], label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw new UserFacingError(`${label} has an unknown field (${key}).`);
  }
}

function readMoney(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new UserFacingError(`${label} must be a number.`);
  if (Math.abs(value) > MONEY_LIMIT) throw new UserFacingError(`${label} is out of range.`);
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function readOptionalMoney(record: Record<string, unknown>, field: string, label: string): number | undefined {
  if (!(field in record) || record[field] == null) return undefined;
  return readMoney(record[field], label);
}

export function parseFinanceSnapshot(input: unknown): FinanceSnapshot {
  if (!isRecord(input)) throw new UserFacingError("The snapshot must be a JSON object.");
  assertOnly(input, TOP_FIELDS, "Snapshot");

  const generatedAt = input.generatedAt;
  if (typeof generatedAt !== "string" || !generatedAt.trim() || Number.isNaN(Date.parse(generatedAt))) {
    throw new UserFacingError("generatedAt must be a date.");
  }

  const source = input.source;
  if (typeof source !== "string" || !source.trim() || source.trim().length > 120) {
    throw new UserFacingError("source must be a short label.");
  }

  if (input.currency !== "USD") throw new UserFacingError("currency must be USD.");

  if (!Array.isArray(input.periods) || input.periods.length === 0 || input.periods.length > 240) {
    throw new UserFacingError("periods must list each month as YYYY-MM.");
  }
  const periods: string[] = [];
  for (const period of input.periods) {
    if (typeof period !== "string" || !MONTH_RE.test(period)) {
      throw new UserFacingError("periods must list each month as YYYY-MM.");
    }
    periods.push(period);
  }
  if (new Set(periods).size !== periods.length) throw new UserFacingError("periods lists a month more than once.");
  periods.sort();

  if (!isRecord(input.company)) throw new UserFacingError("company must list a total for each month.");
  const companyKeys = Object.keys(input.company);
  if (companyKeys.length !== periods.length || companyKeys.some((key) => !periods.includes(key))) {
    throw new UserFacingError("company must include each month in periods, and no others.");
  }
  const company: FinanceSnapshot["company"] = {};
  for (const month of periods) {
    const row = input.company[month];
    if (!isRecord(row)) throw new UserFacingError(`company ${month} must be an object.`);
    assertOnly(row, COMPANY_FIELDS, `company ${month}`);
    const parsed: CompanyMonth = {
      income: readMoney(row.income, `company ${month} income`),
      cogs: readMoney(row.cogs, `company ${month} cogs`),
      grossProfit: readMoney(row.grossProfit, `company ${month} grossProfit`),
      expenses: readMoney(row.expenses, `company ${month} expenses`),
      netIncome: readMoney(row.netIncome, `company ${month} netIncome`),
    };
    company[month] = parsed;
  }

  if (!isRecord(input.divisions)) throw new UserFacingError("divisions must be an object.");
  const divisions: FinanceSnapshot["divisions"] = {};
  for (const [name, rows] of Object.entries(input.divisions)) {
    if (!ALLOWED_DIVISIONS.has(name)) {
      throw new UserFacingError(`Unknown division "${name.slice(0, 80)}". Use the names in FINANCE.md.`);
    }
    if (!isRecord(rows)) throw new UserFacingError(`${name} must list each month.`);
    const rowKeys = Object.keys(rows);
    if (rowKeys.length !== periods.length || rowKeys.some((key) => !periods.includes(key))) {
      throw new UserFacingError(`${name} must include each month in periods, and no others.`);
    }
    const parsedRows: Record<string, DivisionMonth> = {};
    for (const month of periods) {
      const row = rows[month];
      if (!isRecord(row)) throw new UserFacingError(`${name} ${month} must be an object.`);
      assertOnly(row, DIVISION_FIELDS, `${name} ${month}`);
      const division: DivisionMonth = { revenue: readMoney(row.revenue, `${name} ${month} revenue`) };
      const cogs = readOptionalMoney(row, "cogs", `${name} ${month} cogs`);
      const expenses = readOptionalMoney(row, "expenses", `${name} ${month} expenses`);
      const netIncome = readOptionalMoney(row, "netIncome", `${name} ${month} netIncome`);
      if (cogs != null) division.cogs = cogs;
      if (expenses != null) division.expenses = expenses;
      if (netIncome != null) division.netIncome = netIncome;
      parsedRows[month] = division;
    }
    divisions[name as DivisionName] = parsedRows;
  }

  if (!Array.isArray(input.notes)) throw new UserFacingError("notes must be a list of text.");
  if (input.notes.length > 40) throw new UserFacingError("notes has too many entries.");
  const notes = input.notes.map((note) => {
    if (typeof note !== "string") throw new UserFacingError("notes must be text.");
    const trimmed = note.trim();
    if (!trimmed || trimmed.length > 400) throw new UserFacingError("Each note must be 400 characters or less.");
    return trimmed;
  });

  return {
    generatedAt: generatedAt.trim(),
    source: source.trim(),
    currency: "USD",
    periods,
    company,
    divisions,
    notes,
  };
}
