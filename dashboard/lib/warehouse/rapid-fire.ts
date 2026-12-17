import {
  formatUnitCount,
  isAssetEpc,
  normalizeAssetEpc,
  parsePurchasePrice,
  purchaseDateUtc,
  type AssetCreateInput,
} from "./asset-fields";

/**
 * Rapid-fire queues RFID stickers on the wand. Nothing is sent to Lasso
 * until the batch is confirmed. A blank asset tag is intentional.
 */

export type QueuedSticker = {
  epc: string;
  error: string;
};

export type RapidFireDecision =
  | { action: "ignore" }
  | { action: "reject"; tone: "bad" | "warn"; message: string }
  | { action: "stage"; epc: string };

const IN_BATCH = "That sticker is already in this batch.";
const ALREADY_ADDED = "That sticker was already added this session.";

export function rapidFireScan(input: {
  busy: boolean;
  code: string;
  queued: readonly string[];
  added: readonly string[];
  purchaseDate: string;
  purchasePrice: string;
}): RapidFireDecision {
  if (input.busy) return { action: "ignore" };
  const epc = normalizeAssetEpc(input.code);
  if (!isAssetEpc(epc)) return { action: "reject", tone: "bad", message: "RFID tags are 24 hex characters." };
  if (input.queued.some((item) => normalizeAssetEpc(item) === epc)) {
    return { action: "reject", tone: "warn", message: IN_BATCH };
  }
  if (input.added.some((item) => normalizeAssetEpc(item) === epc)) {
    return { action: "reject", tone: "warn", message: ALREADY_ADDED };
  }
  const problem = batchReady(input);
  if (problem) return { action: "reject", tone: "bad", message: problem };
  return { action: "stage", epc };
}

export function batchReady(input: { purchaseDate: string; purchasePrice: string }): string | null {
  try {
    purchaseDateUtc(input.purchaseDate);
    parsePurchasePrice(input.purchasePrice);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Check the purchase date and price.";
  }
}

/** Newest scan first, so the last sticker is at the top of the list. */
export function stageSticker(queued: readonly QueuedSticker[], epc: string): QueuedSticker[] {
  const code = normalizeAssetEpc(epc);
  if (!isAssetEpc(code)) return [...queued];
  return [{ epc: code, error: "" }, ...queued.filter((item) => normalizeAssetEpc(item.epc) !== code)];
}

export function removeSticker(queued: readonly QueuedSticker[], epc: string): QueuedSticker[] {
  const code = normalizeAssetEpc(epc);
  return queued.filter((item) => normalizeAssetEpc(item.epc) !== code);
}

export function markStickerError(queued: readonly QueuedSticker[], epc: string, error: string): QueuedSticker[] {
  const code = normalizeAssetEpc(epc);
  return queued.map((item) => (normalizeAssetEpc(item.epc) === code ? { epc: item.epc, error } : item));
}

/** Oldest scan first. The first cable in the pile is written first. */
export function stickersToSend(queued: readonly QueuedSticker[]): QueuedSticker[] {
  return [...queued].reverse();
}

export function batchProgress(current: number, total: number): string {
  return `Adding ${current} of ${total}…`;
}

export function batchConfirmLine(count: number, productName: string): string {
  const noun = count === 1 ? "serialized asset" : "serialized assets";
  return `Add ${formatUnitCount(count)} ${noun} to ${productName} in Lasso?`;
}

export function reviewButtonLabel(count: number): string {
  return `Review & add ${formatUnitCount(count)} to Lasso`;
}

export function batchSummary(queued: number, added: number, untracked: number | null): string {
  const line = `${formatUnitCount(queued)} queued · ${formatUnitCount(added)} added this session`;
  if (untracked == null || !Number.isFinite(untracked)) return line;
  return `${line} · ${formatUnitCount(untracked)} untracked in Lasso`;
}

export function batchResultLine(added: number, stillQueued: number): string {
  if (stillQueued <= 0) {
    return added === 1 ? "Added 1 to Lasso." : `Added ${formatUnitCount(added)} to Lasso.`;
  }
  const left = stillQueued === 1 ? "1 still queued" : `${formatUnitCount(stillQueued)} still queued`;
  return `${formatUnitCount(added)} added. ${left}.`;
}

export function leaveBatchLine(count: number): string {
  if (count === 1) return "1 sticker is queued and has not been added to Lasso.";
  return `${formatUnitCount(count)} stickers are queued and have not been added to Lasso.`;
}

/** A rate limit should stop the rest of the batch instead of hammering Lasso. */
export function shouldStopBatch(message: string): boolean {
  return /limiting requests/i.test(message);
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
