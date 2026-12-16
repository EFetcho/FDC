import { outcomeFromLookup, type ReadOutcome } from "../../lib/warehouse/scan-queue";

export type AssetOrder = { when: "current" | "next"; label: string };

export type AssetItem = {
  id: string;
  productName: string;
  productDetail: string;
  serial: string;
  assetTag: string;
  status: string;
  warehouse: string;
  orders: AssetOrder[];
  listenCode: string;
};

export type AssetReadResult =
  | { ok: true; unknown: true; message: string }
  | { ok: true; unknown: false; item: AssetItem }
  | { ok: false; transient: boolean; message: string };

function asItem(value: unknown): AssetItem | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.productName !== "string") return null;
  const orders: AssetOrder[] = [];
  if (Array.isArray(row.orders)) {
    for (const order of row.orders) {
      if (!order || typeof order !== "object") continue;
      const when = (order as { when?: unknown }).when;
      const label = (order as { label?: unknown }).label;
      if ((when !== "current" && when !== "next") || typeof label !== "string" || !label.trim()) continue;
      orders.push({ when, label: label.trim() });
    }
  }
  return {
    id: typeof row.id === "string" ? row.id : "",
    productName: row.productName,
    productDetail: typeof row.productDetail === "string" ? row.productDetail : "",
    serial: typeof row.serial === "string" ? row.serial : "",
    assetTag: typeof row.assetTag === "string" ? row.assetTag : "",
    status: typeof row.status === "string" ? row.status : "",
    warehouse: typeof row.warehouse === "string" ? row.warehouse : "",
    orders,
    listenCode: typeof row.listenCode === "string" ? row.listenCode : "",
  };
}

export type LookupCard = { item: AssetItem; matched: string };

export type ItemLookupResult =
  | { ok: true; unknown: true; message: string }
  | { ok: true; unknown: false; matches: LookupCard[]; total: number }
  | { ok: false; transient: boolean; message: string };

function asMatch(value: unknown): LookupCard | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const item = asItem(row.item);
  const matched = typeof row.matched === "string" ? row.matched.trim() : "";
  if (!item || !matched) return null;
  return { item, matched };
}

/** GET only. Item lookup. Identification and Find it keep fetchAssetRead. */
export async function fetchItemLookup(code: string): Promise<ItemLookupResult> {
  let response: Response;
  try {
    const params = new URLSearchParams({ code });
    response = await fetch(`/api/warehouse/assets/lookup?${params.toString()}`, { cache: "no-store" });
  } catch (error) {
    return {
      ok: false,
      transient: true,
      message: error instanceof Error ? error.message : "That read did not finish.",
    };
  }
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    unknown?: boolean;
    message?: string;
    error?: string;
    total?: number;
    matches?: unknown;
    asset?: { productName?: string };
  };
  if (response.ok && body.unknown === true) {
    return { ok: true, unknown: true, message: body.message?.trim() || "Nothing matches that code." };
  }
  if (response.ok && body.ok === true && Array.isArray(body.matches)) {
    const matches = body.matches.map(asMatch).filter((match): match is LookupCard => Boolean(match));
    const total = typeof body.total === "number" && body.total >= matches.length ? body.total : matches.length;
    if (matches.length === 0) {
      return { ok: true, unknown: true, message: "Nothing matches that code." };
    }
    return { ok: true, unknown: false, matches, total };
  }
  const outcome: ReadOutcome = outcomeFromLookup(response.status, body, code);
  return { ok: false, transient: outcome.transient, message: outcome.message };
}

/** GET only. Identification leaves matchTag off so each tag is one asset-serial lookup. */
export async function fetchAssetRead(code: string, matchTag: boolean): Promise<AssetReadResult> {
  let response: Response;
  try {
    const params = new URLSearchParams({ code });
    if (matchTag) params.set("matchTag", "1");
    response = await fetch(`/api/warehouse/assets/read?${params.toString()}`, { cache: "no-store" });
  } catch (error) {
    return {
      ok: false,
      transient: true,
      message: error instanceof Error ? error.message : "That read did not finish.",
    };
  }
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    unknown?: boolean;
    message?: string;
    error?: string;
    item?: unknown;
    asset?: { productName?: string };
  };
  if (response.ok && body.unknown === true) {
    return { ok: true, unknown: true, message: body.message?.trim() || "Not in Lasso" };
  }
  if (response.ok && body.ok === true) {
    const item = asItem(body.item);
    if (item) return { ok: true, unknown: false, item };
  }
  const outcome: ReadOutcome = outcomeFromLookup(response.status, body, code);
  return { ok: false, transient: outcome.transient, message: outcome.message };
}
