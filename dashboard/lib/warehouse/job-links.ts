import type { JobKind, SheetProgress } from "./orders";

/** Confirmed is the default. All adds unconfirmed quotes. */
export type JobScope = "confirmed" | "all";

export function jobScopeFromParam(quoting: string | undefined): JobScope {
  return quoting === "1" ? "all" : "confirmed";
}

export function includeQuoting(scope: JobScope): boolean {
  return scope === "all";
}

/** Job list URL. Confirmed omits the query so the default view stays `/warehouse`. */
export function jobListPath(kind: JobKind, scope: JobScope): string {
  const query = new URLSearchParams();
  if (kind === "return") query.set("tab", "returns");
  if (scope === "all") query.set("quoting", "1");
  const text = query.toString();
  return text ? `/warehouse?${text}` : "/warehouse";
}

export function jobPagePath(orderId: string, kind: JobKind, scope: JobScope, sheet: boolean): string {
  const query = new URLSearchParams();
  query.set("kind", kind);
  if (scope === "all") query.set("quoting", "1");
  const base = sheet ? `/warehouse/${orderId}/sheet` : `/warehouse/${orderId}`;
  return `${base}?${query.toString()}`;
}

/** Paused and active sheets open the scan page. Everything else opens the job. */
export function jobCardPath(orderId: string, kind: JobKind, scope: JobScope, progress: SheetProgress | null): string {
  const openSheet = progress === "paused" || progress === "active";
  return jobPagePath(orderId, kind, scope, openSheet);
}
