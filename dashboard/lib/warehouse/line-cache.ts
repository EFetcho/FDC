import { store } from "../store";

const LINE_TTL = 60;

export type CachedOrderLines = { groups: unknown[]; lines: unknown[] };

export function orderLinesKey(orderId: string): string {
  return `warehouse:lasso:lines:v1:${orderId}`;
}

export async function readOrderLines(orderId: string): Promise<CachedOrderLines | null> {
  const raw = await store.get(orderLinesKey(orderId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedOrderLines;
    if (!parsed || !Array.isArray(parsed.groups) || !Array.isArray(parsed.lines)) return null;
    return { groups: parsed.groups, lines: parsed.lines };
  } catch {
    return null;
  }
}

export async function writeOrderLines(orderId: string, value: CachedOrderLines): Promise<void> {
  await store.set(orderLinesKey(orderId), JSON.stringify(value), LINE_TTL);
}

/** Drops the cached lines so the next open reads Lasso again. */
export async function invalidateOrderLines(orderId: string): Promise<void> {
  await store.del(orderLinesKey(orderId));
}
