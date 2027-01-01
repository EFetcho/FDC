import { UserFacingError } from "../errors";
import { store } from "../store";

const KEY = "warehouse:rfid:changelog";
const REV_KEY = "warehouse:rfid:changelog:rev";
const LIMIT = 200;
const SAVE_TRIES = 12;

export type RfidChange = {
  id: string;
  at: string;
  actorEmail: string;
  actorName: string;
  assetId: string;
  productName: string;
  action: "convert" | "undo";
  dryRun: boolean;
  lassoWrite: boolean;
  serialConfirmed: boolean | null;
  stencilKnown: boolean;
  stencilSource: "api" | "seed" | "unknown";
  before: { assetSerialCode: string; manufacturerSerialNumber?: string | null; stencil?: string | null };
  after: { assetSerialCode: string; manufacturerSerialNumber?: string | null; stencil?: string | null };
  payload: { method: "PATCH"; url: string; body: Record<string, string | null> };
  undone?: boolean;
  undoOf?: string;
};

function parseList(raw: string | null): RfidChange[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === "object" && typeof (item as RfidChange).id === "string") as RfidChange[];
  } catch {
    return [];
  }
}

export async function loadChanges(): Promise<RfidChange[]> {
  return parseList(await store.get(KEY));
}

async function mutateChanges(change: (list: RfidChange[]) => RfidChange[]): Promise<RfidChange[]> {
  for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
    const rev = await store.getRev(REV_KEY);
    const list = parseList(await store.get(KEY));
    const next = change(list);
    if (await store.cas(KEY, REV_KEY, rev, JSON.stringify(next))) return next;
  }
  throw new UserFacingError("Someone else saved a conversion at the same time. Try again.", 409);
}

export async function appendChange(change: RfidChange): Promise<RfidChange[]> {
  return mutateChanges((list) => [change, ...list].slice(0, LIMIT));
}

export async function markUndone(id: string): Promise<RfidChange | null> {
  let found: RfidChange | null = null;
  await mutateChanges((list) => {
    found = list.find((item) => item.id === id) ?? null;
    if (found) found.undone = true;
    return list;
  });
  return found;
}

export function changelogDocument(changes: RfidChange[]) {
  return {
    version: 1,
    source: "fdc-dashboard",
    description:
      "Barcode to RFID conversions from /warehouse/assets. manufacturerSerialNumber is Mfr Serial Number. assetSerialCode is the asset serial. dryRun true means Lasso was not changed. Lasso Lucy can poll this list.",
    changes,
  };
}
