import { UserFacingError } from "../errors";

/** One Lasso event. The box writes this. Status close-out also updates it, then the override map wins on read. */
export const PL_INDEX_KEY = "crm:pl:index";

/** Owner close-out. Accounting Allen's box sync must not undo a Final mark. */
export const PL_STATUS_OVERRIDES_KEY = "crm:pl:status-overrides";

export function plEventKey(lassoEventId: string): string {
  if (!/^\d{1,12}$/.test(lassoEventId)) {
    throw new UserFacingError("Event id must be the numeric Lasso id.");
  }
  return `crm:pl:event:${lassoEventId}`;
}

export const PROJECT_PL_STATUSES = ["Estimate", "In progress", "Final"] as const;
export type ProjectPlStatus = (typeof PROJECT_PL_STATUSES)[number];

export const PAYROLL_STATUSES = ["PENDING", "ESTIMATED", "FINAL"] as const;
export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];

export const COST_COVERAGE = ["none", "partial", "full"] as const;
export type CostCoverage = (typeof COST_COVERAGE)[number];

export const EXPENSE_CATEGORIES = [
  "AMEX",
  "per diem",
  "contract labor",
  "fuel",
  "trucking/truck rental",
  "food",
  "flights",
  "rideshare",
  "lodging",
  "mileage",
  "parking/tolls",
  "ground transport",
  "equipment subrental",
  "supplies",
  "shipping",
  "venue fees",
  "client entertainment",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const CONFIDENCE = ["high", "medium", "low"] as const;
export type ExpenseConfidence = (typeof CONFIDENCE)[number];

/** Common sources. Other short labels are kept. This is not a closed list. */
export const KNOWN_EXPENSE_SOURCES = [
  "AMEX",
  "bill",
  "contract labor",
  "per diem",
  "payroll",
  "freelancer",
  "subrental",
  "fuel",
  "airfare",
  "mileage",
  "other",
] as const;

export const COSTS_UNTRACKED_WARNING = "Costs not fully tracked, so margin is overstated";
export const PAYROLL_PENDING_LABEL = "Payroll pending";
export const PAYROLL_PENDING_NOTE = "Payroll is pending and is left out of net.";
export const ESTIMATE_TAG = "est.";

/**
 * Benchmark placeholder covering rent, utilities, and other general overhead.
 * Applied to contracted revenue when the P&L is drawn. It is not stored.
 */
export const HOUSE_OVERHEAD_RATE = 0.205;

export const NET_AFTER_HOUSE_PENDING_LABEL = "before in-house payroll (pending)";

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  AMEX: "AMEX",
  "per diem": "Per diem",
  "contract labor": "Contract labor",
  fuel: "Fuel",
  "trucking/truck rental": "Trucking / truck rental",
  food: "Food",
  flights: "Flights",
  rideshare: "Rideshare",
  lodging: "Lodging",
  mileage: "Mileage",
  "parking/tolls": "Parking / tolls",
  "ground transport": "Ground transport",
  "equipment subrental": "Equipment subrental",
  supplies: "Supplies",
  shipping: "Shipping",
  "venue fees": "Venue fees",
  "client entertainment": "Client entertainment",
  other: "Other",
};

const SOURCE_LABELS: Record<string, string> = {
  AMEX: "AMEX",
  bill: "Bill",
  "contract labor": "Contract labor",
  "per diem": "Per diem",
  payroll: "Payroll",
  freelancer: "Freelancer",
  subrental: "Subrental",
  fuel: "Fuel",
  airfare: "Airfare",
  mileage: "Mileage",
  other: "Other",
};

const CATEGORY_ALIASES: Record<string, ExpenseCategory> = {
  amex: "AMEX",
  "per diem": "per diem",
  "per-diem": "per diem",
  perdiem: "per diem",
  "contract labor": "contract labor",
  "contract-labor": "contract labor",
  fuel: "fuel",
  "truck rental": "trucking/truck rental",
  trucking: "trucking/truck rental",
  "trucking/truck rental": "trucking/truck rental",
  food: "food",
  flight: "flights",
  flights: "flights",
  airfare: "flights",
  rideshare: "rideshare",
  lodging: "lodging",
  mileage: "mileage",
  miles: "mileage",
  "parking/tolls": "parking/tolls",
  parking: "parking/tolls",
  tolls: "parking/tolls",
  "parking and tolls": "parking/tolls",
  "ground transport": "ground transport",
  "ground-transport": "ground transport",
  "equipment subrental": "equipment subrental",
  "equipment sub-rental": "equipment subrental",
  supplies: "supplies",
  shipping: "shipping",
  freight: "shipping",
  "venue fees": "venue fees",
  "venue fee": "venue fees",
  "client entertainment": "client entertainment",
  entertainment: "client entertainment",
  other: "other",
};

const SOURCE_CANONICAL: Record<string, string> = {
  amex: "AMEX",
  bill: "bill",
  "contract labor": "contract labor",
  "per diem": "per diem",
  payroll: "payroll",
  freelancer: "freelancer",
  subrental: "subrental",
  "sub-rental": "subrental",
  "sub rental": "subrental",
  fuel: "fuel",
  airfare: "airfare",
  mileage: "mileage",
  other: "other",
};

export type ProjectPlExpense = {
  date: string;
  /** Company or payee. Empty when the line only names a person. */
  vendor: string;
  /** Person for a per diem or mileage reimbursement. Empty when the line is a vendor. */
  person: string;
  amount: number;
  category: ExpenseCategory;
  source: string;
  confidence: ExpenseConfidence;
  ref: string;
  notes: string;
  estimated: boolean;
};

/**
 * In-house wages for the whole project.
 * `amount` is null while payroll is pending. Null is not zero, and it is not subtracted from net.
 * Person lines are never part of this object.
 */
export type InHousePayroll = {
  amount: number | null;
  status: PayrollStatus;
};

export type ProjectPlTotals = {
  directCosts: number;
  grossProfit: number;
  /** Gross profit divided by contracted revenue, in percent. 0 when contracted is 0. */
  marginPct: number;
  /** Null while in-house payroll is pending. Pending wages are left out, not treated as $0. */
  netAfterPayroll: number | null;
};

export type ProjectPlRevenue = {
  contracted: number;
  invoiced: number;
  collected: number;
};

export type ProjectPlRecord = {
  lassoEventId: string;
  lassoCode: string;
  eventName: string;
  client: string;
  startDate: string;
  endDate: string;
  quoteNumbers: string[];
  qboInvoiceNumbers: string[];
  revenue: ProjectPlRevenue;
  expenses: ProjectPlExpense[];
  inHousePayroll: InHousePayroll;
  costCoverage: CostCoverage;
  totals: ProjectPlTotals;
  notes: string[];
  status: ProjectPlStatus;
  updatedAt: string;
  sourceNote: string;
};

export type ProjectPlSummary = {
  lassoEventId: string;
  lassoCode: string;
  eventName: string;
  client: string;
  startDate: string;
  endDate: string;
  /** Contracted revenue, pre-tax. */
  revenue: number;
  directCosts: number;
  grossProfit: number;
  marginPct: number;
  inHousePayroll: number | null;
  netAfterPayroll: number | null;
  costCoverage: CostCoverage;
  status: ProjectPlStatus;
  updatedAt: string;
};

export type ProjectPlIndex = {
  updatedAt: string;
  events: ProjectPlSummary[];
};

/** Projects whose in-house payroll is a number, not pending. Net belongs next to this gross profit. */
export type PayrollKnown = {
  count: number;
  revenue: number;
  directCosts: number;
  grossProfit: number;
  netAfterPayroll: number | null;
  houseOverhead: number;
  /** Gross profit minus known in-house payroll minus house overhead. Null when count is 0. */
  netAfterHouse: number | null;
};

export type RollupSlice = {
  count: number;
  revenue: number;
  directCosts: number;
  grossProfit: number;
  marginPct: number;
  netAfterPayroll: number | null;
  /** Sum of house overhead on every project in this slice. */
  houseOverhead: number;
  /**
   * Net after house for projects with known payroll only.
   * Null when none have a payroll amount. Not a total for the whole slice while any payroll is pending.
   */
  netAfterHouse: number | null;
  /**
   * Gross profit minus house overhead on projects whose payroll is pending.
   * Null when every project in the slice has known payroll.
   */
  netAfterHouseBeforePayroll: number | null;
  pendingPayrollCount: number;
  payrollKnown: PayrollKnown;
};

const NOTE_LIMIT = 2000;

export type RollupTotals = RollupSlice & {
  untrackedCount: number;
  fullyTracked: RollupSlice;
};

const MONEY_LIMIT = 1_000_000_000_000;
const RECORD_FIELDS = [
  "lassoEventId",
  "lassoCode",
  "eventName",
  "client",
  "startDate",
  "endDate",
  "quoteNumbers",
  "qboInvoiceNumbers",
  "revenue",
  "expenses",
  "inHousePayroll",
  "costCoverage",
  "costsTracked",
  "totals",
  "notes",
  "status",
  "updatedAt",
  "sourceNote",
];
const DROPPED_RECORD_FIELDS = ["payrollLines", "payrollPeople", "payrollEmployees", "employees", "people", "costsTracked"];
const EXPENSE_FIELDS = ["date", "vendor", "person", "amount", "category", "source", "confidence", "ref", "notes", "estimated"];
const PAYROLL_FIELDS = ["amount", "status"];
const DROPPED_PAYROLL_FIELDS = ["lines", "people", "employees", "names", "crew", "staff", "wages"];
const REVENUE_FIELDS = ["contracted", "invoiced", "collected"];
const TOTAL_FIELDS = ["directCosts", "grossProfit", "marginPct", "netAfterPayroll"];
const SUMMARY_FIELDS = [
  "lassoEventId",
  "lassoCode",
  "eventName",
  "client",
  "startDate",
  "endDate",
  "revenue",
  "directCosts",
  "grossProfit",
  "marginPct",
  "inHousePayroll",
  "netAfterPayroll",
  "costCoverage",
  "costsTracked",
  "status",
  "updatedAt",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function assertFields(record: Record<string, unknown>, allowed: readonly string[], dropped: readonly string[], label: string): void {
  for (const key of Object.keys(record)) {
    if (dropped.includes(key) || allowed.includes(key)) continue;
    throw new UserFacingError(`${label} has an unknown field (${key}).`);
  }
}

export function moneyCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

function readMoney(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new UserFacingError(`${label} must be a number.`);
  if (Math.abs(value) > MONEY_LIMIT) throw new UserFacingError(`${label} is out of range.`);
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  if (Math.abs(rounded - value) > 1e-6) throw new UserFacingError(`${label} must be in cents.`);
  return rounded;
}

function readPayrollAmount(value: unknown, label: string): number | null {
  if (value === null) return null;
  return readMoney(value, label);
}

function clipText(value: string, max: number): string {
  const cleaned = value.replace(/[\u0000-\u001f]/g, "").trim();
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

function readText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new UserFacingError(`${label} must be text.`);
  const clipped = clipText(value, max);
  if (clipped.length < min) {
    throw new UserFacingError(`${label} must be ${min === 0 ? `at most ${max}` : `${min}–${max}`} characters.`);
  }
  return clipped;
}

/** A bad optional string is left blank. A long one is shortened. The rest of the event stays. */
function readOptionalText(record: Record<string, unknown>, field: string, _label: string, max: number): string {
  if (!(field in record) || record[field] == null) return "";
  if (typeof record[field] !== "string") return "";
  return clipText(record[field], max);
}

function readDate(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new UserFacingError(`${label} must be YYYY-MM-DD.`);
  }
  const [year, month, day] = value.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) {
    throw new UserFacingError(`${label} must be YYYY-MM-DD.`);
  }
  return value;
}

function readTimestamp(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 40 || Number.isNaN(Date.parse(value))) {
    throw new UserFacingError(`${label} must be a date.`);
  }
  return value.trim();
}

function readIdList(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new UserFacingError(`${label} must be a list.`);
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clipped = clipText(item, 40);
    if (clipped) ids.push(clipped);
    if (ids.length >= 40) break;
  }
  return ids;
}

function readCategory(value: unknown): ExpenseCategory {
  if (typeof value !== "string") throw new UserFacingError("Expense category must be text.");
  const category = CATEGORY_ALIASES[value.trim().toLowerCase()];
  if (!category) {
    throw new UserFacingError(`Expense category must be one of: ${EXPENSE_CATEGORIES.join(", ")}.`);
  }
  return category;
}

function readSource(value: unknown): string {
  const text = readText(value, "Expense source", 1, 40);
  return SOURCE_CANONICAL[text.toLowerCase()] ?? text;
}

function readCoverage(record: Record<string, unknown>, label: string): CostCoverage {
  if (record.costCoverage === "none" || record.costCoverage === "partial" || record.costCoverage === "full") {
    return record.costCoverage;
  }
  if ((record.costCoverage == null || record.costCoverage === undefined) && typeof record.costsTracked === "boolean") {
    return record.costsTracked ? "full" : "none";
  }
  throw new UserFacingError(`${label} must be none, partial, or full.`);
}

export function marginPercent(revenue: number, grossProfit: number): number {
  const revenueCents = moneyCents(revenue);
  if (revenueCents === 0) return 0;
  return Math.round((moneyCents(grossProfit) / revenueCents) * 10000) / 100;
}

/**
 * Payroll cost for the P&L view. This does not change stored totals.
 * A stored in-house payroll amount wins, including a known zero.
 * When that amount is missing and net after payroll is known, the cost is
 * revenue − direct costs − net after payroll.
 * Null means payroll is unknown. Callers show a dash, not $0.
 */
export function displayPayrollCost(input: {
  revenue: number;
  directCosts: number;
  inHousePayroll: number | null;
  netAfterPayroll: number | null;
}): number | null {
  if (input.inHousePayroll != null) return input.inHousePayroll;
  if (input.netAfterPayroll == null) return null;
  return (moneyCents(input.revenue) - moneyCents(input.directCosts) - moneyCents(input.netAfterPayroll)) / 100;
}

/** Payroll implied by gross profit minus a known net after payroll. Null when that net is missing. */
export function payrollCostFromGross(grossProfit: number, netAfterPayroll: number | null): number | null {
  if (netAfterPayroll == null) return null;
  return (moneyCents(grossProfit) - moneyCents(netAfterPayroll)) / 100;
}

/** 0.205 is 205 per 1,000. Integers keep a binary 0.205 from rounding a cent the wrong way. */
const HOUSE_OVERHEAD_PER_THOUSAND = Math.round(HOUSE_OVERHEAD_RATE * 1000);

function houseOverheadCents(revenueCents: number): number {
  if (revenueCents === 0) return 0;
  const negative = revenueCents < 0;
  const absolute = Math.abs(revenueCents);
  const whole = Math.floor(absolute / 1000) * HOUSE_OVERHEAD_PER_THOUSAND;
  const remainder = absolute % 1000;
  const extra = Math.round((remainder * HOUSE_OVERHEAD_PER_THOUSAND) / 1000);
  const cents = whole + extra;
  return negative ? -cents : cents;
}

/** 20.5% of contracted revenue, in dollars. Zero when that revenue is zero. */
export function houseOverhead(contractedRevenue: number): number {
  return houseOverheadCents(moneyCents(contractedRevenue)) / 100;
}

export type HouseAllocation = {
  houseOverhead: number;
  netAfterHouse: number;
  /** Net after house divided by contracted revenue, in percent. 0 when revenue is 0. */
  pctOfRevenue: number;
  /** In-house payroll is pending, so it was not subtracted. */
  beforePayroll: boolean;
};

/**
 * Net after house is gross profit minus house overhead, minus in-house payroll when that amount is known.
 * Pending payroll is left out, not treated as a stored zero, and `beforePayroll` says so.
 */
export function houseAllocation(input: {
  contracted: number;
  grossProfit: number;
  inHousePayroll: number | null;
}): HouseAllocation {
  const overhead = houseOverhead(input.contracted);
  const beforePayroll = input.inHousePayroll == null;
  const payrollCents = input.inHousePayroll == null ? 0 : moneyCents(input.inHousePayroll);
  const netCents = moneyCents(input.grossProfit) - payrollCents - moneyCents(overhead);
  const netAfterHouse = netCents / 100;
  return {
    houseOverhead: overhead,
    netAfterHouse,
    pctOfRevenue: marginPercent(input.contracted, netAfterHouse),
    beforePayroll,
  };
}

export function marginIsOverstated(coverage: CostCoverage): boolean {
  return coverage !== "full";
}

/**
 * Direct costs are the expense lines. In-house payroll is not one of them.
 * A null payroll amount is pending: net stays null instead of subtracting zero.
 */
export function projectPlTotals(input: {
  contracted: number;
  expenses: { amount: number }[];
  inHousePayroll: number | null;
}): ProjectPlTotals {
  const directCents = input.expenses.reduce((sum, line) => sum + moneyCents(line.amount), 0);
  const contractedCents = moneyCents(input.contracted);
  const grossCents = contractedCents - directCents;
  const totals: ProjectPlTotals = {
    directCosts: directCents / 100,
    grossProfit: grossCents / 100,
    marginPct: marginPercent(contractedCents / 100, grossCents / 100),
    netAfterPayroll: null,
  };
  if (input.inHousePayroll == null) return totals;
  totals.netAfterPayroll = (grossCents - moneyCents(input.inHousePayroll)) / 100;
  return totals;
}

function sameMoney(a: number, b: number): boolean {
  return moneyCents(a) === moneyCents(b);
}

function sameNet(a: number | null, b: number | null): boolean {
  if (a == null || b == null) return a == null && b == null;
  return sameMoney(a, b);
}

function parseExpense(value: unknown, index: number): ProjectPlExpense {
  if (!isRecord(value)) throw new UserFacingError(`Expense ${index + 1} must be an object.`);
  assertFields(value, EXPENSE_FIELDS, [], `Expense ${index + 1}`);
  const vendor = readOptionalText(value, "vendor", `Expense ${index + 1} vendor`, 160);
  const person = readOptionalText(value, "person", `Expense ${index + 1} person`, 120);
  if (!vendor && !person) throw new UserFacingError(`Expense ${index + 1} needs a vendor or a person.`);
  const confidence = value.confidence === "high" || value.confidence === "medium" || value.confidence === "low" ? value.confidence : "low";
  const estimated = value.estimated === true;
  return {
    date: readDate(value.date, `Expense ${index + 1} date`),
    vendor,
    person,
    amount: readMoney(value.amount, `Expense ${index + 1} amount`),
    category: readCategory(value.category),
    source: readSource(value.source),
    confidence,
    ref: readOptionalText(value, "ref", `Expense ${index + 1} ref`, 80),
    notes: readOptionalText(value, "notes", `Expense ${index + 1} notes`, NOTE_LIMIT),
    estimated,
  };
}

function parsePayroll(value: unknown): InHousePayroll {
  if (!isRecord(value)) throw new UserFacingError("inHousePayroll must be an object.");
  assertFields(value, PAYROLL_FIELDS, DROPPED_PAYROLL_FIELDS, "inHousePayroll");
  if (!("amount" in value)) throw new UserFacingError("inHousePayroll amount must be a number or null.");
  const status = value.status;
  if (status !== "PENDING" && status !== "ESTIMATED" && status !== "FINAL") {
    throw new UserFacingError("inHousePayroll status must be PENDING, ESTIMATED, or FINAL.");
  }
  return { amount: readPayrollAmount(value.amount, "inHousePayroll amount"), status };
}

function parseRevenue(value: unknown): ProjectPlRevenue {
  if (!isRecord(value)) throw new UserFacingError("revenue must be an object.");
  assertFields(value, REVENUE_FIELDS, [], "revenue");
  return {
    contracted: readMoney(value.contracted, "revenue.contracted"),
    invoiced: readMoney(value.invoiced, "revenue.invoiced"),
    collected: readMoney(value.collected, "revenue.collected"),
  };
}

function parseNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const notes: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clipped = clipText(item, NOTE_LIMIT);
    if (!clipped) continue;
    notes.push(clipped);
    if (notes.length >= 40) break;
  }
  return notes;
}

export function parseProjectPl(input: unknown): ProjectPlRecord {
  if (!isRecord(input)) throw new UserFacingError("The P&L record must be a JSON object.");
  assertFields(input, RECORD_FIELDS, DROPPED_RECORD_FIELDS, "P&L record");
  const lassoEventId = readText(input.lassoEventId, "lassoEventId", 1, 12);
  if (!/^\d{1,12}$/.test(lassoEventId)) throw new UserFacingError("lassoEventId must be the numeric Lasso id.");
  const startDate = readDate(input.startDate, "startDate");
  const endDate = readDate(input.endDate, "endDate");
  if (endDate < startDate) throw new UserFacingError("endDate must be on or after startDate.");
  if (!Array.isArray(input.expenses)) throw new UserFacingError("expenses must be a list.");
  if (input.expenses.length > 2000) throw new UserFacingError("expenses has too many lines.");
  const expenses = input.expenses.map((line, index) => parseExpense(line, index));
  const revenue = parseRevenue(input.revenue);
  const inHousePayroll = parsePayroll(input.inHousePayroll);
  const costCoverage = readCoverage(input, "costCoverage");
  if (!isRecord(input.totals)) throw new UserFacingError("totals must be an object.");
  assertFields(input.totals, TOTAL_FIELDS, [], "totals");
  const computed = projectPlTotals({
    contracted: revenue.contracted,
    expenses,
    inHousePayroll: inHousePayroll.amount,
  });
  const directCosts = readMoney(input.totals.directCosts, "totals.directCosts");
  const grossProfit = readMoney(input.totals.grossProfit, "totals.grossProfit");
  const marginPct = readMoney(input.totals.marginPct, "totals.marginPct");
  if (!("netAfterPayroll" in input.totals)) throw new UserFacingError("totals.netAfterPayroll must be a number or null.");
  const netAfterPayroll = readPayrollAmount(input.totals.netAfterPayroll, "totals.netAfterPayroll");
  if (!sameMoney(directCosts, computed.directCosts)) {
    throw new UserFacingError("totals.directCosts must equal the expense lines.");
  }
  if (!sameMoney(grossProfit, computed.grossProfit)) {
    throw new UserFacingError("totals.grossProfit must be contracted revenue minus direct costs.");
  }
  if (Math.abs(marginPct - computed.marginPct) > 0.001) {
    throw new UserFacingError("totals.marginPct must be gross profit divided by contracted revenue.");
  }
  if (!sameNet(netAfterPayroll, computed.netAfterPayroll)) {
    throw new UserFacingError(
      inHousePayroll.amount == null
        ? "totals.netAfterPayroll must be null while payroll is pending."
        : "totals.netAfterPayroll must be gross profit minus in-house payroll.",
    );
  }
  const status = input.status;
  if (status !== "Estimate" && status !== "In progress" && status !== "Final") {
    throw new UserFacingError("status must be Estimate, In progress, or Final.");
  }
  return {
    lassoEventId,
    lassoCode: readText(input.lassoCode, "lassoCode", 1, 40),
    eventName: readText(input.eventName, "eventName", 1, 200),
    client: readText(input.client, "client", 1, 200),
    startDate,
    endDate,
    quoteNumbers: readIdList(input.quoteNumbers, "quoteNumbers"),
    qboInvoiceNumbers: readIdList(input.qboInvoiceNumbers, "qboInvoiceNumbers"),
    revenue,
    expenses,
    inHousePayroll,
    costCoverage,
    totals: computed,
    notes: parseNotes(input.notes),
    status,
    updatedAt: readTimestamp(input.updatedAt, "updatedAt"),
    sourceNote: typeof input.sourceNote === "string" ? clipText(input.sourceNote, NOTE_LIMIT) : "",
  };
}

function parseSummary(value: unknown, index: number): ProjectPlSummary {
  if (!isRecord(value)) throw new UserFacingError(`Index event ${index + 1} must be an object.`);
  assertFields(value, SUMMARY_FIELDS, ["costsTracked"], `Index event ${index + 1}`);
  const lassoEventId = readText(value.lassoEventId, `Index event ${index + 1} lassoEventId`, 1, 12);
  if (!/^\d{1,12}$/.test(lassoEventId)) throw new UserFacingError("lassoEventId must be the numeric Lasso id.");
  const startDate = readDate(value.startDate, `Index event ${index + 1} startDate`);
  const endDate = readDate(value.endDate, `Index event ${index + 1} endDate`);
  if (endDate < startDate) throw new UserFacingError("endDate must be on or after startDate.");
  if (!("inHousePayroll" in value)) throw new UserFacingError(`Index event ${index + 1} inHousePayroll must be a number or null.`);
  if (!("netAfterPayroll" in value)) throw new UserFacingError(`Index event ${index + 1} netAfterPayroll must be a number or null.`);
  const revenue = readMoney(value.revenue, `Index event ${index + 1} revenue`);
  const directCosts = readMoney(value.directCosts, `Index event ${index + 1} directCosts`);
  const grossProfit = readMoney(value.grossProfit, `Index event ${index + 1} grossProfit`);
  const marginPct = readMoney(value.marginPct, `Index event ${index + 1} marginPct`);
  const inHousePayroll = readPayrollAmount(value.inHousePayroll, `Index event ${index + 1} inHousePayroll`);
  const netAfterPayroll = readPayrollAmount(value.netAfterPayroll, `Index event ${index + 1} netAfterPayroll`);
  const computed = projectPlTotals({ contracted: revenue, expenses: [{ amount: directCosts }], inHousePayroll });
  if (!sameMoney(grossProfit, computed.grossProfit)) {
    throw new UserFacingError(`Index event ${index + 1} grossProfit must be revenue minus direct costs.`);
  }
  if (Math.abs(marginPct - computed.marginPct) > 0.001) {
    throw new UserFacingError(`Index event ${index + 1} marginPct must be gross profit divided by revenue.`);
  }
  if (!sameNet(netAfterPayroll, computed.netAfterPayroll)) {
    throw new UserFacingError(
      inHousePayroll == null
        ? `Index event ${index + 1} netAfterPayroll must be null while payroll is pending.`
        : `Index event ${index + 1} netAfterPayroll must be gross profit minus in-house payroll.`,
    );
  }
  const status = value.status;
  if (status !== "Estimate" && status !== "In progress" && status !== "Final") {
    throw new UserFacingError("status must be Estimate, In progress, or Final.");
  }
  return {
    lassoEventId,
    lassoCode: readText(value.lassoCode, `Index event ${index + 1} lassoCode`, 1, 40),
    eventName: readText(value.eventName, `Index event ${index + 1} eventName`, 1, 200),
    client: readText(value.client, `Index event ${index + 1} client`, 1, 200),
    startDate,
    endDate,
    revenue,
    directCosts,
    grossProfit,
    marginPct: computed.marginPct,
    inHousePayroll,
    netAfterPayroll: computed.netAfterPayroll,
    costCoverage: readCoverage(value, `Index event ${index + 1} costCoverage`),
    status,
    updatedAt: readTimestamp(value.updatedAt, `Index event ${index + 1} updatedAt`),
  };
}

export function parseProjectPlIndex(input: unknown): ProjectPlIndex {
  if (!isRecord(input)) throw new UserFacingError("The P&L index must be a JSON object.");
  assertFields(input, ["updatedAt", "events"], [], "P&L index");
  if (!Array.isArray(input.events)) throw new UserFacingError("events must be a list.");
  if (input.events.length > 5000) throw new UserFacingError("events has too many rows.");
  const events = input.events.map((row, index) => parseSummary(row, index));
  const ids = new Set(events.map((row) => row.lassoEventId));
  if (ids.size !== events.length) throw new UserFacingError("The P&L index lists an event more than once.");
  return { updatedAt: readTimestamp(input.updatedAt, "updatedAt"), events };
}

export function projectPlSummary(record: ProjectPlRecord): ProjectPlSummary {
  return {
    lassoEventId: record.lassoEventId,
    lassoCode: record.lassoCode,
    eventName: record.eventName,
    client: record.client,
    startDate: record.startDate,
    endDate: record.endDate,
    revenue: record.revenue.contracted,
    directCosts: record.totals.directCosts,
    grossProfit: record.totals.grossProfit,
    marginPct: record.totals.marginPct,
    inHousePayroll: record.inHousePayroll.amount,
    netAfterPayroll: record.totals.netAfterPayroll,
    costCoverage: record.costCoverage,
    status: record.status,
    updatedAt: record.updatedAt,
  };
}

function sumMoney(values: number[]): number {
  return values.reduce((sum, value) => sum + moneyCents(value), 0) / 100;
}

function sliceOf(rows: ProjectPlSummary[]): RollupSlice {
  const revenue = sumMoney(rows.map((row) => row.revenue));
  const directCosts = sumMoney(rows.map((row) => row.directCosts));
  const grossProfit = sumMoney(rows.map((row) => row.grossProfit));
  const knownRows = rows.filter((row) => row.netAfterPayroll != null);
  const pendingRows = rows.filter((row) => row.inHousePayroll == null);
  const knownNets = knownRows.map((row) => row.netAfterPayroll as number);
  const knownHouse = knownRows.map((row) => houseAllocation({
    contracted: row.revenue,
    grossProfit: row.grossProfit,
    inHousePayroll: row.inHousePayroll,
  }));
  const pendingHouse = pendingRows.map((row) => houseAllocation({
    contracted: row.revenue,
    grossProfit: row.grossProfit,
    inHousePayroll: row.inHousePayroll,
  }));
  const netAfterHouse = knownHouse.length === 0 ? null : sumMoney(knownHouse.map((item) => item.netAfterHouse));
  return {
    count: rows.length,
    revenue,
    directCosts,
    grossProfit,
    marginPct: marginPercent(revenue, grossProfit),
    netAfterPayroll: knownNets.length === 0 ? null : sumMoney(knownNets),
    houseOverhead: sumMoney(rows.map((row) => houseOverhead(row.revenue))),
    netAfterHouse,
    netAfterHouseBeforePayroll: pendingHouse.length === 0 ? null : sumMoney(pendingHouse.map((item) => item.netAfterHouse)),
    pendingPayrollCount: pendingRows.length,
    payrollKnown: {
      count: knownRows.length,
      revenue: sumMoney(knownRows.map((row) => row.revenue)),
      directCosts: sumMoney(knownRows.map((row) => row.directCosts)),
      grossProfit: sumMoney(knownRows.map((row) => row.grossProfit)),
      netAfterPayroll: knownNets.length === 0 ? null : sumMoney(knownNets),
      houseOverhead: sumMoney(knownHouse.map((item) => item.houseOverhead)),
      netAfterHouse,
    },
  };
}

/** How many projects in this total have a payroll amount. */
export function payrollNetLabel(known: number, total: number): string {
  return `Payroll known (${known} of ${total} projects)`;
}

export type HouseRollupDisplay = {
  amount: number;
  pctOfRevenue: number;
  beforePayroll: boolean;
};

/**
 * The total to show for a slice.
 * Null when known payroll and pending payroll are mixed, so those two nets are not added together.
 * When every project is pending, the amount is before in-house payroll and `beforePayroll` is true.
 */
export function houseRollupDisplay(slice: RollupSlice): HouseRollupDisplay | null {
  if (slice.count === 0) return null;
  if (slice.pendingPayrollCount === 0 && slice.netAfterHouse != null) {
    return {
      amount: slice.netAfterHouse,
      pctOfRevenue: marginPercent(slice.revenue, slice.netAfterHouse),
      beforePayroll: false,
    };
  }
  if (slice.payrollKnown.count === 0 && slice.netAfterHouseBeforePayroll != null) {
    return {
      amount: slice.netAfterHouseBeforePayroll,
      pctOfRevenue: marginPercent(slice.revenue, slice.netAfterHouseBeforePayroll),
      beforePayroll: true,
    };
  }
  return null;
}

/** Pending payroll is left out of net. It is not added as zero. */
export function rollupTotals(rows: ProjectPlSummary[]): RollupTotals {
  return {
    ...sliceOf(rows),
    untrackedCount: rows.filter((row) => marginIsOverstated(row.costCoverage)).length,
    fullyTracked: sliceOf(rows.filter((row) => row.costCoverage === "full")),
  };
}

export function expenseWho(line: { vendor: string; person: string }): string {
  if (line.person && line.vendor) return `${line.person} · ${line.vendor}`;
  return line.person || line.vendor;
}

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

export type ExpenseGroup = {
  category: ExpenseCategory;
  label: string;
  total: number;
  lines: ProjectPlExpense[];
};

export function groupExpenses(expenses: ProjectPlExpense[]): ExpenseGroup[] {
  return EXPENSE_CATEGORIES.flatMap((category) => {
    const lines = expenses
      .filter((line) => line.category === category)
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || expenseWho(a).localeCompare(expenseWho(b)));
    if (lines.length === 0) return [];
    return [{
      category,
      label: CATEGORY_LABELS[category],
      total: sumMoney(lines.map((line) => line.amount)),
      lines,
    }];
  });
}

/** Numeric Lasso event id from a deal's lassoUrl. Quote links and other paths do not match. */
export function lassoEventIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const match = parsed.pathname.match(/\/events\/(\d{1,12})(?=\/|$)/i);
  return match?.[1] ?? null;
}

export function formatMarginPct(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (Number.isInteger(rounded)) return `${rounded}%`;
  const fixed = rounded.toFixed(2);
  return `${fixed.endsWith("0") ? fixed.slice(0, -1) : fixed}%`;
}

export function houseOverheadLabel(): string {
  return `House overhead (${formatMarginPct(HOUSE_OVERHEAD_RATE * 100)} of revenue)`;
}
