import { UserFacingError, friendlyError } from "../errors";
import { applyScan, type PullSheet, type ScanEffect, type SheetActor, type SheetLine } from "./pull-sheet";
import { identifyForPull, type PullIdentity } from "./rfid-service";

export type SheetScanDeps = {
  /** Defaults to the handheld lookup. Tests can substitute a counter. */
  identify?: (code: string) => Promise<PullIdentity>;
};

export function lassoBusy(error: unknown): boolean {
  return error instanceof UserFacingError && (error.status === 429 || /limiting requests/i.test(error.message));
}

/**
 * One barcode or RFID code onto a pull/return sheet.
 * Shared by the handheld scan route and the archway. Lookup only — nothing here writes to Lasso.
 */
export async function scanOneCode(
  sheet: PullSheet,
  lines: SheetLine[],
  actor: SheetActor,
  code: string,
  deps: SheetScanDeps = {},
): Promise<{ sheet: PullSheet; effect: ScanEffect; message: string; transient: boolean }> {
  const identify = deps.identify ?? identifyForPull;
  let identified: PullIdentity;
  try {
    identified = await identify(code);
  } catch (error) {
    if (lassoBusy(error)) {
      return { sheet, effect: "error", message: "Lasso is busy. Trying again.", transient: true };
    }
    identified = { ok: false, message: friendlyError(error, "That scan could not be checked.") };
  }
  const applied = applyScan(
    sheet,
    lines,
    actor,
    identified.ok
      ? { ok: true, code, assetId: identified.assetId, productId: identified.productId, productName: identified.productName }
      : { ok: false, code, message: identified.message },
  );
  return { sheet: applied.sheet, effect: applied.effect, message: applied.message, transient: false };
}
