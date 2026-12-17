import {
  isAssetEpc,
  normalizeAssetEpc,
  parsePurchasePrice,
  purchaseDateUtc,
  type AssetCreateInput,
} from "./asset-fields";

/**
 * Rapid-fire adds one RFID sticker at a time with no asset tag #.
 * The scan decides; the screen does not add while a request is in flight.
 */

export type RapidFireDecision =
  | { action: "ignore" }
  | { action: "reject"; tone: "bad" | "warn"; message: string }
  | { action: "submit"; epc: string };

const SESSION_DUPLICATE = "That sticker was already tagged this session.";

export function rapidFireScan(input: {
  busy: boolean;
  code: string;
  seen: readonly string[];
  purchaseDate: string;
  purchasePrice: string;
}): RapidFireDecision {
  if (input.busy) return { action: "ignore" };
  const epc = normalizeAssetEpc(input.code);
  if (!isAssetEpc(epc)) return { action: "reject", tone: "bad", message: "RFID tags are 24 hex characters." };
  if (input.seen.some((item) => normalizeAssetEpc(item) === epc)) {
    return { action: "reject", tone: "warn", message: SESSION_DUPLICATE };
  }
  try {
    purchaseDateUtc(input.purchaseDate);
    parsePurchasePrice(input.purchasePrice);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check the purchase date and price.";
    return { action: "reject", tone: "bad", message };
  }
  return { action: "submit", epc };
}

/** One rapid-fire add. The asset tag is blank on purpose. */
export function rapidFireRequest(input: {
  productId: string;
  epc: string;
  purchaseDate: string;
  purchasePrice: string;
}): AssetCreateInput {
  return {
    productId: input.productId,
    epc: normalizeAssetEpc(input.epc),
    assetTag: "",
    noAssetTag: true,
    purchaseDate: input.purchaseDate,
    purchasePrice: input.purchasePrice,
  };
}

/** Remember a sticker that was added. A repeat does not grow the list. */
export function rememberTaggedEpc(seen: readonly string[], epc: string): string[] {
  const code = normalizeAssetEpc(epc);
  if (!isAssetEpc(code)) return [...seen];
  if (seen.some((item) => normalizeAssetEpc(item) === code)) return [...seen];
  return [...seen, code];
}
