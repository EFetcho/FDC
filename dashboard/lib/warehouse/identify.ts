export type IdentifyKind = "pending" | "known" | "unknown" | "error";

export type IdentifyRead = {
  code: string;
  kind: IdentifyKind;
  productName?: string;
  assetTag?: string;
  status?: string;
  message?: string;
};

export type IdentifyAsset = {
  code: string;
  assetTag: string;
  status: string;
};

export type IdentifyGroup = {
  productName: string;
  count: number;
  /** Crew line, for example "HDMI 25ft x8". */
  label: string;
  assets: IdentifyAsset[];
};

export type IdentifySummary = {
  /** Known assets only. Pending, unknown, and errors are counted apart. */
  total: number;
  unknownCount: number;
  errorCount: number;
  pendingCount: number;
  groups: IdentifyGroup[];
  unknown: { code: string }[];
  errors: { code: string; message: string }[];
};

export function groupLabel(productName: string, count: number): string {
  return `${productName} x${count}`;
}

/** Hide the fallback status string when Lasso did not send one. */
export function displayStatus(status: string | undefined): string {
  const text = status?.trim() ?? "";
  if (!text || text.toLowerCase() === "status not set") return "";
  return text;
}

/**
 * Group a finished identification pass by product name.
 * Counts sort high to low. Equal counts sort by name.
 * Unknown tags and errors stay out of the product groups.
 */
export function groupIdentifyReads(reads: IdentifyRead[]): IdentifySummary {
  const buckets = new Map<string, IdentifyAsset[]>();
  const unknown: { code: string }[] = [];
  const errors: { code: string; message: string }[] = [];
  let pendingCount = 0;

  for (const read of reads) {
    if (read.kind === "pending") {
      pendingCount += 1;
      continue;
    }
    if (read.kind === "unknown") {
      unknown.push({ code: read.code });
      continue;
    }
    if (read.kind === "error") {
      errors.push({ code: read.code, message: read.message?.trim() ?? "" });
      continue;
    }
    const productName = read.productName?.trim() || "Unknown item";
    const assets = buckets.get(productName) ?? [];
    assets.push({
      code: read.code,
      assetTag: read.assetTag?.trim() ?? "",
      status: displayStatus(read.status),
    });
    buckets.set(productName, assets);
  }

  const groups = [...buckets.entries()].map(([productName, assets]) => ({
    productName,
    count: assets.length,
    label: groupLabel(productName, assets.length),
    assets,
  }));
  groups.sort((a, b) => b.count - a.count || a.productName.localeCompare(b.productName, "en"));

  return {
    total: groups.reduce((sum, group) => sum + group.count, 0),
    unknownCount: unknown.length,
    errorCount: errors.length,
    pendingCount,
    groups,
    unknown,
    errors,
  };
}
