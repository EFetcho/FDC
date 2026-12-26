import demoRows from "../../fixtures/crm-pl-needs-routing.json";
import { demoMode, PL_NEEDS_ROUTING_TAB, plSheetId } from "../config";
import { UserFacingError } from "../errors";
import { googleFetch } from "../google";
import {
  NEEDS_ROUTING_RANGE,
  assertRoutingDecision,
  canonicalRoutingDecision,
  chargesFromSheet,
  confirmChargeRow,
  findChargeById,
  locateChargeForWrite,
  type NeedsRoutingCharge,
} from "./needs-routing";

export type NeedsRoutingLoad =
  | { status: "ready"; pending: NeedsRoutingCharge[]; count: number; shows: string[] }
  | { status: "error"; message: string };

export type NeedsRoutingSheet = {
  readRange(): Promise<string[][]>;
  readRow(rowNumber: number): Promise<string[]>;
  writeDecision(rowNumber: number, decision: string): Promise<void>;
};

type DemoSheet = { values: string[][] };

const demoGlobal = globalThis as unknown as { __fdcNeedsRouting?: DemoSheet };

function tabRange(a1: string): string {
  return `'${PL_NEEDS_ROUTING_TAB.replace(/'/g, "''")}'!${a1}`;
}

function cloneRows(values: string[][]): string[][] {
  return values.map((row) => [...row]);
}

function demoSheet(): DemoSheet {
  if (!demoGlobal.__fdcNeedsRouting) {
    demoGlobal.__fdcNeedsRouting = { values: cloneRows(demoRows as string[][]) };
  }
  return demoGlobal.__fdcNeedsRouting;
}

export function resetDemoNeedsRouting(): void {
  demoGlobal.__fdcNeedsRouting = { values: cloneRows(demoRows as string[][]) };
}

function demoClient(): NeedsRoutingSheet {
  return {
    async readRange() {
      return cloneRows(demoSheet().values);
    },
    async readRow(rowNumber: number) {
      return [...(demoSheet().values[rowNumber - 1] ?? [])];
    },
    async writeDecision(rowNumber: number, decision: string) {
      const sheet = demoSheet();
      const row = sheet.values[rowNumber - 1] ?? [];
      while (row.length < 9) row.push("");
      row[7] = decision;
      sheet.values[rowNumber - 1] = row;
    },
  };
}

async function sheetsFetch(email: string, path: string, init?: RequestInit): Promise<Response> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(plSheetId())}${path}`;
  return googleFetch(email, url, init);
}

export function googleNeedsRoutingSheet(email: string): NeedsRoutingSheet {
  return {
    async readRange() {
      const encoded = encodeURIComponent(tabRange(NEEDS_ROUTING_RANGE));
      const response = await sheetsFetch(email, `/values/${encoded}?valueRenderOption=FORMATTED_VALUE`);
      const json = (await response.json()) as { values?: string[][] };
      return json.values ?? [];
    },
    async readRow(rowNumber: number) {
      if (!Number.isInteger(rowNumber) || rowNumber < 2 || rowNumber > 500) {
        throw new UserFacingError("That charge row is not on the Needs Routing sheet.");
      }
      const encoded = encodeURIComponent(tabRange(`A${rowNumber}:I${rowNumber}`));
      const response = await sheetsFetch(email, `/values/${encoded}?valueRenderOption=FORMATTED_VALUE`);
      const json = (await response.json()) as { values?: string[][] };
      return json.values?.[0] ?? [];
    },
    async writeDecision(rowNumber: number, decision: string) {
      if (!Number.isInteger(rowNumber) || rowNumber < 2 || rowNumber > 500) {
        throw new UserFacingError("That charge row is not on the Needs Routing sheet.");
      }
      const a1 = tabRange(`H${rowNumber}`);
      await sheetsFetch(email, `/values/${encodeURIComponent(a1)}?valueInputOption=USER_ENTERED`, {
        method: "PUT",
        body: JSON.stringify({ range: a1, majorDimension: "ROWS", values: [[decision]] }),
      });
    },
  };
}

export function needsRoutingSheet(email: string): NeedsRoutingSheet {
  if (demoMode()) return demoClient();
  return googleNeedsRoutingSheet(email);
}

export async function loadNeedsRouting(email: string, shows: string[]): Promise<NeedsRoutingLoad> {
  try {
    const values = await needsRoutingSheet(email).readRange();
    const parsed = chargesFromSheet(values);
    return { status: "ready", pending: parsed.pending, count: parsed.count, shows };
  } catch (error) {
    const message = error instanceof UserFacingError ? error.message : "Needs Routing could not be read.";
    return { status: "error", message };
  }
}

/**
 * Re-reads the sheet, finds the charge by column I, then re-reads that row
 * and writes column H only when the ID still matches.
 */
export async function writeNeedsRoutingDecision(
  sheet: NeedsRoutingSheet,
  input: { id: string; decision: string; shows: string[] },
): Promise<NeedsRoutingCharge> {
  const id = input.id.trim();
  if (!id) throw new UserFacingError("That charge is missing an ID.");
  const values = await sheet.readRange();
  const located = locateChargeForWrite(values, id);
  const current = findChargeById(values, id);
  if (!current) throw new UserFacingError("That charge is no longer on the Needs Routing sheet.", 409);
  assertRoutingDecision(input.decision, input.shows, current.suggestedShow);
  const decision = canonicalRoutingDecision(input.decision, input.shows);
  const latest = await sheet.readRow(located.rowNumber);
  confirmChargeRow(latest, id);
  await sheet.writeDecision(located.rowNumber, decision);
  const after = await sheet.readRow(located.rowNumber);
  if ((after[8] ?? "").trim() !== id) {
    throw new UserFacingError("That charge moved on the sheet. Refresh and try again.", 409);
  }
  return {
    ...current,
    decision,
    rowNumber: located.rowNumber,
  };
}

export async function decideNeedsRoutingCharge(
  email: string,
  input: { id: string; decision: string; shows: string[] },
): Promise<NeedsRoutingCharge> {
  return writeNeedsRoutingDecision(needsRoutingSheet(email), input);
}
