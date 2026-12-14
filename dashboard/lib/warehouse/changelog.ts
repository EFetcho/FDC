import { store } from "../store";

const KEY = "warehouse:rfid:changelog";
const LIMIT = 200;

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

export async function appendChange(change: RfidChange): Promise<RfidChange[]> {
  const list = await loadChanges();
  const next = [change, ...list].slice(0, LIMIT);
  await store.set(KEY, JSON.stringify(next));
  return next;
}

export async function markUndone(id: string): Promise<RfidChange | null> {
  const list = await loadChanges();
  const found = list.find((item) => item.id === id);
  if (!found) return null;
  found.undone = true;
  await store.set(KEY, JSON.stringify(list));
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
