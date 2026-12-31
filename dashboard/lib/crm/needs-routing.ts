import { extractAmexLast4 } from "../amexCardholders";
import { UserFacingError } from "../errors";

export const NEEDS_ROUTING_RANGE = "A1:I500";
export const NEEDS_ROUTING_HEADERS = [
  "Type",
  "Date",
  "Merchant / contractor",
  "Amount",
  "Suggested show",
  "Confidence",
  "Why",
  "Eric's decision",
  "ID",
] as const;

export const ROUTING_APPROVE = "ok";
export const ROUTING_BUCKETS = ["inventory", "overhead"] as const;
export const ROUTING_DISMISS = ["vinyl", "emergency services", "personal", "deny"] as const;

export type NeedsRoutingCharge = {
  rowNumber: number;
  type: string;
  date: string;
  merchant: string;
  amount: number | null;
  amountLabel: string;
  suggestedShow: string;
  confidence: string;
  why: string;
  decision: string;
  id: string;
  /** Last 4 of the Amex that made the charge, when the sheet text includes it. */
  cardLast4: string | null;
};

export type NeedsRoutingWrite = {
  rowNumber: number;
  id: string;
  decision: string;
};

function cell(row: string[] | undefined, index: number): string {
  return (row?.[index] ?? "").replace(/[\u0000-\u001f]/g, "").trim();
}

export function parseSheetAmount(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "-$1");
  if (!cleaned) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isUnreviewedDecision(decision: string): boolean {
  return decision.trim() === "";
}

/** Header row plus blank lines are skipped. A row without an ID is not a charge. */
export function parseNeedsRoutingRows(values: string[][]): NeedsRoutingCharge[] {
  const charges: NeedsRoutingCharge[] = [];
  values.forEach((row, index) => {
    if (index === 0) return;
    const id = cell(row, 8);
    const merchant = cell(row, 2);
    const amountLabel = cell(row, 3);
    if (!id && !merchant && !amountLabel && !cell(row, 0) && !cell(row, 1)) return;
    if (!id) return;
    const type = cell(row, 0);
    const why = cell(row, 6);
    charges.push({
      rowNumber: index + 1,
      type,
      date: cell(row, 1),
      merchant: merchant || "(no merchant)",
      amount: parseSheetAmount(amountLabel),
      amountLabel,
      suggestedShow: cell(row, 4),
      confidence: cell(row, 5),
      why,
      decision: cell(row, 7),
      id,
      cardLast4: extractAmexLast4([type, merchant, why].filter(Boolean).join(" ")),
    });
  });
  return charges;
}

export function unreviewedCharges(charges: NeedsRoutingCharge[]): NeedsRoutingCharge[] {
  return charges.filter((charge) => isUnreviewedDecision(charge.decision));
}

export function findChargeById(values: string[][], id: string): NeedsRoutingCharge | null {
  const wanted = id.trim();
  if (!wanted) return null;
  return parseNeedsRoutingRows(values).find((charge) => charge.id === wanted) ?? null;
}

/**
 * Concurrent sheet edits can move a charge. The write is allowed only when
 * column I on that row is still the same ID.
 */
export function chargeIdMatches(row: string[] | undefined, id: string): boolean {
  return cell(row, 8) === id.trim() && id.trim() !== "";
}

export function locateChargeForWrite(values: string[][], id: string): NeedsRoutingWrite {
  const charge = findChargeById(values, id);
  if (!charge) throw new UserFacingError("That charge is no longer on the Needs Routing sheet.", 409);
  if (!isUnreviewedDecision(charge.decision)) {
    throw new UserFacingError("That charge already has a decision.", 409);
  }
  return { rowNumber: charge.rowNumber, id: charge.id, decision: "" };
}

export function confirmChargeRow(row: string[] | undefined, id: string): void {
  if (!chargeIdMatches(row, id)) {
    throw new UserFacingError("That charge moved on the sheet. Refresh and try again.", 409);
  }
  if (!isUnreviewedDecision(cell(row, 7))) {
    throw new UserFacingError("That charge already has a decision.", 409);
  }
}

export function routingShowNames(shows: readonly string[]): string[] {
  const names: string[] = [];
  for (const show of shows) {
    const name = show.trim();
    if (!name) continue;
    if (names.some((item) => item.toLowerCase() === name.toLowerCase())) continue;
    names.push(name);
  }
  return names;
}

export function allowedRoutingDecisions(shows: readonly string[]): string[] {
  return [ROUTING_APPROVE, ...ROUTING_BUCKETS, ...ROUTING_DISMISS, ...routingShowNames(shows)];
}

export function normalizeRoutingDecision(value: unknown): string {
  if (typeof value !== "string") throw new UserFacingError("Pick a decision first.");
  const decision = value.replace(/[\u0000-\u001f]/g, "").trim();
  if (!decision) throw new UserFacingError("Pick a decision first.");
  if (decision.length > 200) throw new UserFacingError("That decision is too long.");
  return decision;
}

export function assertRoutingDecision(decision: string, shows: readonly string[], suggestedShow: string): void {
  const allowed = allowedRoutingDecisions(shows);
  const match = allowed.find((item) => item.toLowerCase() === decision.toLowerCase());
  if (!match) throw new UserFacingError("That decision is not one of the routing choices.");
  if (match.toLowerCase() === ROUTING_APPROVE && !suggestedShow.trim()) {
    throw new UserFacingError("Approve needs a suggested show. Re-route the charge instead.");
  }
}

/** Canonical value written to column H. Approve is always `ok`. */
export function canonicalRoutingDecision(decision: string, shows: readonly string[]): string {
  const allowed = allowedRoutingDecisions(shows);
  const match = allowed.find((item) => item.toLowerCase() === decision.toLowerCase());
  return match ?? decision;
}

export function chargesFromSheet(values: string[][]): { pending: NeedsRoutingCharge[]; count: number } {
  const pending = unreviewedCharges(parseNeedsRoutingRows(values));
  return { pending, count: pending.length };
}
