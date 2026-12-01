export const MAX_ESTIMATED_VALUE = 500_000;

export const ESTIMATED_VALUE_AMOUNT_MESSAGE = "Estimated value needs to be a dollar amount.";
export const ESTIMATED_VALUE_RANGE_MESSAGE = "Estimated value can't be more than $500,000.";

export const ESTIMATED_VALUE_INPUT = {
  type: "number",
  min: 0,
  max: MAX_ESTIMATED_VALUE,
  step: "any",
} as const;

export function roundEstimatedValue(value: number): number {
  return Math.round(value * 100) / 100;
}

export function estimatedValueIssue(value: number): string | null {
  if (!Number.isFinite(value) || value < 0) return ESTIMATED_VALUE_AMOUNT_MESSAGE;
  if (roundEstimatedValue(value) > MAX_ESTIMATED_VALUE) return ESTIMATED_VALUE_RANGE_MESSAGE;
  return null;
}

export function estimatedValueIssueFromField(value: unknown): string | null {
  if (value == null || value === "") return null;
  const amount = typeof value === "number" ? value : Number(value);
  return estimatedValueIssue(amount);
}

/** Values already stored are checked on load. The cap is the same $500,000 write limit, so a saved deal such as $149,496.18 still loads. */
export function storedDealValueAllowed(value: unknown): boolean {
  if (value == null) return true;
  return typeof value === "number" && estimatedValueIssue(value) == null;
}
