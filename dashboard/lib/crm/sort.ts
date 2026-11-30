export type SortDir = "asc" | "desc";

export type SortState<K extends string> = {
  key: K;
  dir: SortDir;
};

export function nextSort<K extends string>(current: SortState<K> | null, key: K, firstDir: SortDir = "asc"): SortState<K> {
  if (!current || current.key !== key) return { key, dir: firstDir };
  return { key, dir: current.dir === "asc" ? "desc" : "asc" };
}

export function compareText(a: string, b: string, dir: SortDir): number {
  return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) * (dir === "asc" ? 1 : -1);
}

export function compareNumber(a: number, b: number, dir: SortDir): number {
  if (a === b) return 0;
  const delta = a < b ? -1 : 1;
  return dir === "asc" ? delta : -delta;
}

/** Empty values stay at the bottom in either direction. */
export function compareBlankLast(a: string, b: string, dir: SortDir): number {
  const aBlank = a.trim() === "";
  const bBlank = b.trim() === "";
  if (aBlank && bBlank) return 0;
  if (aBlank) return 1;
  if (bBlank) return -1;
  return compareText(a, b, dir);
}
