import { after } from "next/server";
import { lassoWritesEnabledFor } from "./lasso";
import type { RfidChange } from "./changelog";
import { TIME_ZONE } from "../time";

export type RfidSheetAction = "convert" | "undo" | "dry run";

export type RfidSheetLog = {
  timestamp: string;
  user: string;
  action: RfidSheetAction;
  asset_id: string;
  item_name: string;
  old_barcode: string;
  new_rfid: string;
  old_stencil: string;
  new_stencil: string;
  lasso_write: "live" | "dry run";
  notes: string;
};

const TIMEOUT_MS = 4000;

export function formatSheetTimestamp(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  })
    .format(date)
    .replace(/[\u202f\u00a0]/g, " ");
}

export function sheetAction(change: Pick<RfidChange, "action" | "dryRun">): RfidSheetAction {
  if (change.action === "undo") return "undo";
  return change.dryRun ? "dry run" : "convert";
}

function blank(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

function mfrOf(side: { manufacturerSerialNumber?: string | null; stencil?: string | null }): string {
  if ("manufacturerSerialNumber" in side) return blank(side.manufacturerSerialNumber);
  return blank(side.stencil);
}

/** Barcode and RFID stay in those columns for an undo, which reverses them. */
export function sheetLogFromChange(change: RfidChange, notes = "", at = new Date()): RfidSheetLog {
  const undo = change.action === "undo";
  const barcodeSide = undo ? change.after : change.before;
  const rfidSide = undo ? change.before : change.after;
  return {
    timestamp: formatSheetTimestamp(at),
    user: `${change.actorName} <${change.actorEmail}>`,
    action: sheetAction(change),
    asset_id: change.assetId,
    item_name: change.productName || "Unknown item",
    old_barcode: blank(barcodeSide.assetSerialCode),
    new_rfid: blank(rfidSide.assetSerialCode),
    old_stencil: mfrOf(barcodeSide),
    new_stencil: mfrOf(rfidSide),
    lasso_write: change.lassoWrite && lassoWritesEnabledFor({ email: change.actorEmail }) ? "live" : "dry run",
    notes,
  };
}

export async function postRfidSheetLog(
  entry: RfidSheetLog,
  deps?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<void> {
  const url = process.env.RFID_LOG_WEBHOOK_URL?.trim();
  const secret = process.env.RFID_LOG_SECRET?.trim();
  if (!url || !secret) return;
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret, ...entry }),
      signal: controller.signal,
    });
    if (!response.ok) console.error("RFID sheet log was not accepted.", response.status);
  } catch (error) {
    console.error("RFID sheet log failed.", error instanceof Error ? error.message : error);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs after the scan response. A missing webhook or a failed post does not affect the scan. */
export function scheduleRfidSheetLog(entry: RfidSheetLog, defer: (work: () => Promise<void>) => void = deferAfterResponse): void {
  defer(() => postRfidSheetLog(entry));
}

function deferAfterResponse(work: () => Promise<void>): void {
  const safe = () =>
    work().catch((error) => {
      console.error("RFID sheet log failed.", error instanceof Error ? error.message : error);
    });
  try {
    after(safe);
  } catch (error) {
    console.error("RFID sheet log could not be deferred.", error instanceof Error ? error.message : error);
    void safe();
  }
}
