import type { JobKind, LineGroup } from "./orders";
import { normalizeRead } from "./scan-queue";

export const NOT_SENT_TO_LASSO = "Not sent to Lasso yet";

export type SheetStatus = "active" | "paused" | "complete";

export type SheetLine = {
  key: string;
  groupId: string;
  groupName: string;
  productId: string;
  productName: string;
  needed: number;
  warehouse: string;
};

export type SheetActor = { email: string; name: string; at: string };

export type CountedScan = {
  id: string;
  code: string;
  assetId: string;
  productId: string;
  productName: string;
  lineKey: string;
  at: string;
  byEmail: string;
  byName: string;
};

export type UnmatchedScan = {
  id: string;
  code: string;
  assetId: string;
  productId: string;
  productName: string;
  at: string;
  byEmail: string;
  byName: string;
};

export type LookupError = {
  id: string;
  code: string;
  message: string;
  at: string;
  byEmail: string;
  byName: string;
};

export type AddStatus = "pending" | "sent" | "failed";

export type ApprovedAdd = {
  id: string;
  scanId: string;
  code: string;
  assetId: string;
  productId: string;
  productName: string;
  status: AddStatus;
  message: string;
  lineId?: string;
  at: string;
  byEmail: string;
  byName: string;
};

export type SheetOverride = {
  issueKey: string;
  note: string;
  at: string;
  byEmail: string;
  byName: string;
};

export type PullSheet = {
  orderId: string;
  kind: JobKind;
  status: SheetStatus;
  seq: number;
  scans: CountedScan[];
  unmatched: UnmatchedScan[];
  errors: LookupError[];
  adds: ApprovedAdd[];
  overrides: SheetOverride[];
  duplicateCount: number;
  pausedAt?: string;
  completedAt?: string;
  completedByEmail?: string;
  completedByName?: string;
};

export type IdentifiedScan =
  | { ok: true; code: string; assetId: string; productId: string; productName: string }
  | { ok: false; code: string; message: string };

export type ScanEffect = "counted" | "duplicate" | "unmatched" | "error";

export function normalizeProductName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function neededCount(quantity: string): number {
  const trimmed = quantity.trim();
  if (!trimmed) return 1;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return 1;
  if (value <= 0) return 0;
  return Math.round(value);
}

/** Same product in one order group is one line. Needed quantities add up. */
export function sheetLinesFromGroups(groups: LineGroup[]): SheetLine[] {
  const lines: SheetLine[] = [];
  for (const group of groups) {
    for (const line of group.lines) {
      const identity = line.productId || normalizeProductName(line.product) || "item";
      const key = `${group.id}:${identity}`;
      const needed = neededCount(line.quantity);
      const existing = lines.find((item) => item.key === key);
      if (existing) {
        existing.needed += needed;
        if (!existing.warehouse && line.warehouse) existing.warehouse = line.warehouse;
        continue;
      }
      lines.push({
        key,
        groupId: group.id,
        groupName: group.name,
        productId: line.productId,
        productName: line.product,
        needed,
        warehouse: line.warehouse,
      });
    }
  }
  return lines;
}

export function sameProduct(line: SheetLine, asset: { productId: string; productName: string }): boolean {
  const lineId = line.productId.trim();
  const assetId = asset.productId.trim();
  if (lineId && assetId) return lineId === assetId;
  const name = normalizeProductName(asset.productName);
  if (!name || name === "unknown item") return false;
  return normalizeProductName(line.productName) === name;
}

export function countsByLine(sheet: PullSheet): Map<string, number> {
  const counts = new Map<string, number>();
  for (const scan of sheet.scans) counts.set(scan.lineKey, (counts.get(scan.lineKey) ?? 0) + 1);
  return counts;
}

/** Prefer a matching line that still has quantity left. */
export function chooseLine(
  lines: SheetLine[],
  counts: Map<string, number>,
  asset: { productId: string; productName: string },
): SheetLine | null {
  const matches = lines.filter((line) => sameProduct(line, asset));
  if (matches.length === 0) return null;
  return matches.find((line) => (counts.get(line.key) ?? 0) < line.needed) ?? matches[0];
}

export function createSheet(orderId: string, kind: JobKind): PullSheet {
  return {
    orderId,
    kind,
    status: "active",
    seq: 1,
    scans: [],
    unmatched: [],
    errors: [],
    adds: [],
    overrides: [],
    duplicateCount: 0,
  };
}

export function resumeSheet(sheet: PullSheet): PullSheet {
  if (sheet.status !== "paused") return sheet;
  return { ...sheet, status: "active" };
}

export function pauseSheet(sheet: PullSheet, at: string): PullSheet {
  if (sheet.status === "complete") return sheet;
  return { ...sheet, status: "paused", pausedAt: at };
}

function takeId(sheet: PullSheet): { sheet: PullSheet; id: string } {
  return { sheet: { ...sheet, seq: sheet.seq + 1 }, id: String(sheet.seq) };
}

function knownCode(sheet: PullSheet, code: string): boolean {
  const needle = normalizeRead(code);
  const codes = [...sheet.scans, ...sheet.unmatched, ...sheet.adds].map((item) => item.code);
  return codes.some((item) => normalizeRead(item) === needle);
}

function knownAsset(sheet: PullSheet, assetId: string): boolean {
  if (!assetId) return false;
  return [...sheet.scans, ...sheet.unmatched, ...sheet.adds].some((item) => item.assetId === assetId);
}

function dropErrorsFor(sheet: PullSheet, code: string): LookupError[] {
  const needle = normalizeRead(code);
  return sheet.errors.filter((error) => normalizeRead(error.code) !== needle);
}

export function applyScan(
  sheet: PullSheet,
  lines: SheetLine[],
  actor: SheetActor,
  result: IdentifiedScan,
): { sheet: PullSheet; effect: ScanEffect; message: string } {
  const code = normalizeRead(result.code);
  if (!code) return { sheet, effect: "error", message: "That scan could not be read." };
  if (knownCode(sheet, code) || (result.ok && knownAsset(sheet, result.assetId))) {
    return {
      sheet: { ...sheet, duplicateCount: sheet.duplicateCount + 1 },
      effect: "duplicate",
      message: "Already scanned.",
    };
  }
  const issued = takeId(sheet);
  const cleared = dropErrorsFor(issued.sheet, code);
  if (!result.ok) {
    const error: LookupError = {
      id: issued.id,
      code,
      message: result.message || "That scan could not be checked.",
      at: actor.at,
      byEmail: actor.email,
      byName: actor.name,
    };
    return {
      sheet: { ...issued.sheet, errors: [...cleared, error] },
      effect: "error",
      message: error.message,
    };
  }
  const line = chooseLine(lines, countsByLine(issued.sheet), result);
  if (!line) {
    const unmatched: UnmatchedScan = {
      id: issued.id,
      code,
      assetId: result.assetId,
      productId: result.productId,
      productName: result.productName || "Unknown item",
      at: actor.at,
      byEmail: actor.email,
      byName: actor.name,
    };
    return {
      sheet: { ...issued.sheet, errors: cleared, unmatched: [...issued.sheet.unmatched, unmatched] },
      effect: "unmatched",
      message: `${unmatched.productName} is not on this pull sheet.`,
    };
  }
  const scan: CountedScan = {
    id: issued.id,
    code,
    assetId: result.assetId,
    productId: result.productId,
    productName: result.productName || line.productName,
    lineKey: line.key,
    at: actor.at,
    byEmail: actor.email,
    byName: actor.name,
  };
  const next = { ...issued.sheet, errors: cleared, scans: [...issued.sheet.scans, scan] };
  const scanned = countsByLine(next).get(line.key) ?? 0;
  const remaining = Math.max(0, line.needed - scanned);
  return {
    sheet: next,
    effect: "counted",
    message: remaining > 0 ? `${line.productName} counted. ${remaining} left.` : `${line.productName} counted. That line is filled.`,
  };
}

export function approveAdd(
  sheet: PullSheet,
  scanId: string,
  actor: SheetActor,
): { ok: true; sheet: PullSheet; add: ApprovedAdd } | { ok: false; message: string } {
  const scan = sheet.unmatched.find((item) => item.id === scanId);
  if (!scan) return { ok: false, message: "That item is not waiting to be added." };
  if (sheet.adds.some((item) => item.scanId === scanId || item.assetId === scan.assetId)) {
    return { ok: false, message: "That item was already added." };
  }
  const issued = takeId(sheet);
  const add: ApprovedAdd = {
    id: issued.id,
    scanId: scan.id,
    code: scan.code,
    assetId: scan.assetId,
    productId: scan.productId,
    productName: scan.productName,
    status: "pending",
    message: NOT_SENT_TO_LASSO,
    at: actor.at,
    byEmail: actor.email,
    byName: actor.name,
  };
  return {
    ok: true,
    add,
    sheet: {
      ...issued.sheet,
      unmatched: issued.sheet.unmatched.filter((item) => item.id !== scan.id),
      adds: [...issued.sheet.adds, add],
    },
  };
}

export function setAddResult(
  sheet: PullSheet,
  addId: string,
  patch: { status: AddStatus; message: string; lineId?: string },
): PullSheet {
  return {
    ...sheet,
    adds: sheet.adds.map((add) => (add.id === addId ? { ...add, ...patch } : add)),
  };
}

export type SheetIssue = {
  key: string;
  kind: "short" | "lookup" | "unmatched" | "add-pending" | "add-failed";
  label: string;
};

export type PullLineView = SheetLine & { scanned: number; remaining: number };

export function lineViews(sheet: PullSheet, lines: SheetLine[]): PullLineView[] {
  const counts = countsByLine(sheet);
  return lines.map((line) => {
    const scanned = counts.get(line.key) ?? 0;
    return { ...line, scanned, remaining: Math.max(0, line.needed - scanned) };
  });
}

export type PullTotals = {
  needed: number;
  pulled: number;
  left: number;
  extra: number;
  errors: number;
};

/** Needed is the order qty. Pulled stops at that qty. Extra is over-scan plus items not on the sheet. */
export function pullTotals(
  lines: { needed: number; scanned: number; remaining: number }[],
  extra: { unmatched: number; lookupErrors: number; failedAdds: number },
): PullTotals {
  let needed = 0;
  let pulled = 0;
  let left = 0;
  let over = 0;
  for (const line of lines) {
    const ask = Math.max(0, line.needed);
    needed += ask;
    pulled += Math.min(Math.max(0, line.scanned), ask);
    left += Math.max(0, line.remaining);
    over += Math.max(0, line.scanned - ask);
  }
  return {
    needed,
    pulled,
    left,
    extra: over + extra.unmatched,
    errors: extra.lookupErrors + extra.failedAdds,
  };
}

export type ArrangedGroups<T extends { needed: number; remaining: number }> = {
  active: { id: string; name: string; lines: T[] }[];
  nothing: { groupName: string; line: T }[];
};

/** Zero-need lines leave the working list. Open lines stay above lines that are already filled. */
export function arrangePullGroups<T extends { needed: number; remaining: number }>(
  groups: { id: string; name: string; lines: T[] }[],
): ArrangedGroups<T> {
  const split = groups.map((group) => {
    const open = group.lines.filter((line) => line.needed > 0 && line.remaining > 0);
    const filled = group.lines.filter((line) => line.needed > 0 && line.remaining <= 0);
    const nothing = group.lines.filter((line) => line.needed <= 0);
    return { id: group.id, name: group.name, open, filled, nothing };
  });
  const active = [
    ...split.filter((group) => group.open.length > 0),
    ...split.filter((group) => group.open.length === 0 && group.filled.length > 0),
  ].map((group) => ({ id: group.id, name: group.name, lines: [...group.open, ...group.filled] }));
  const nothing = split.flatMap((group) => group.nothing.map((line) => ({ groupName: group.name, line })));
  return { active, nothing };
}

export function openIssues(sheet: PullSheet, lines: SheetLine[]): SheetIssue[] {
  const overridden = new Set(sheet.overrides.map((item) => item.issueKey));
  const issues: SheetIssue[] = [];
  for (const line of lineViews(sheet, lines)) {
    if (line.remaining <= 0) continue;
    const key = `short:${line.key}`;
    if (overridden.has(key)) continue;
    issues.push({ key, kind: "short", label: `Still need ${line.remaining} of ${line.productName}.` });
  }
  for (const error of sheet.errors) {
    const key = `error:${error.id}`;
    if (overridden.has(key)) continue;
    issues.push({ key, kind: "lookup", label: `${error.code}: ${error.message}` });
  }
  for (const scan of sheet.unmatched) {
    const key = `unmatched:${scan.id}`;
    if (overridden.has(key)) continue;
    issues.push({ key, kind: "unmatched", label: `${scan.productName} (${scan.code}) is not on the pull sheet.` });
  }
  for (const add of sheet.adds) {
    if (add.status === "sent") continue;
    const key = `add:${add.id}`;
    if (overridden.has(key)) continue;
    if (add.status === "failed") {
      issues.push({ key, kind: "add-failed", label: `${add.productName} was not added. ${add.message}` });
      continue;
    }
    issues.push({ key, kind: "add-pending", label: `${add.productName}: ${add.message}` });
  }
  return issues;
}

export function applyOverride(sheet: PullSheet, issueKey: string, note: string, actor: SheetActor): PullSheet {
  const override: SheetOverride = {
    issueKey,
    note: note.trim().slice(0, 500),
    at: actor.at,
    byEmail: actor.email,
    byName: actor.name,
  };
  return {
    ...sheet,
    overrides: [...sheet.overrides.filter((item) => item.issueKey !== issueKey), override],
  };
}

export function canFinish(sheet: PullSheet, lines: SheetLine[]): boolean {
  return sheet.status === "active" && openIssues(sheet, lines).length === 0;
}

export function finishSheet(
  sheet: PullSheet,
  lines: SheetLine[],
  actor: SheetActor,
): { ok: true; sheet: PullSheet } | { ok: false; message: string } {
  if (sheet.status === "complete") return { ok: false, message: "This sheet is already complete." };
  if (sheet.status !== "active") return { ok: false, message: "Resume the sheet before completing it." };
  if (openIssues(sheet, lines).length > 0) {
    return { ok: false, message: "Resolve or override every item before completing." };
  }
  return {
    ok: true,
    sheet: {
      ...sheet,
      status: "complete",
      completedAt: actor.at,
      completedByEmail: actor.email,
      completedByName: actor.name,
    },
  };
}

export type PullView = {
  orderId: string;
  kind: JobKind;
  status: SheetStatus;
  groups: { id: string; name: string; lines: PullLineView[] }[];
  unmatched: { id: string; code: string; productName: string; assetId: string }[];
  adds: { id: string; productName: string; code: string; status: AddStatus; message: string }[];
  errors: { id: string; code: string; message: string }[];
  issues: SheetIssue[];
  overrides: { issueKey: string; note: string; at: string; byName: string; byEmail: string }[];
  duplicateCount: number;
  canComplete: boolean;
  completedAt: string | null;
  completedByName: string | null;
};

export function buildPullView(sheet: PullSheet, lines: SheetLine[]): PullView {
  const views = lineViews(sheet, lines);
  const groups: PullView["groups"] = [];
  for (const line of views) {
    let group = groups.find((item) => item.id === line.groupId);
    if (!group) {
      group = { id: line.groupId, name: line.groupName, lines: [] };
      groups.push(group);
    }
    group.lines.push(line);
  }
  return {
    orderId: sheet.orderId,
    kind: sheet.kind,
    status: sheet.status,
    groups,
    unmatched: sheet.unmatched.map((scan) => ({
      id: scan.id,
      code: scan.code,
      productName: scan.productName,
      assetId: scan.assetId,
    })),
    adds: sheet.adds.map((add) => ({
      id: add.id,
      productName: add.productName,
      code: add.code,
      status: add.status,
      message: add.message,
    })),
    errors: sheet.errors.map((error) => ({ id: error.id, code: error.code, message: error.message })),
    issues: openIssues(sheet, lines),
    overrides: sheet.overrides.map((item) => ({
      issueKey: item.issueKey,
      note: item.note,
      at: item.at,
      byName: item.byName,
      byEmail: item.byEmail,
    })),
    duplicateCount: sheet.duplicateCount,
    canComplete: canFinish(sheet, lines),
    completedAt: sheet.completedAt ?? null,
    completedByName: sheet.completedByName ?? null,
  };
}
