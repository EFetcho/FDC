import { lassoRequest, type LassoPage } from "./lasso";
import type { WarehouseOrder } from "./orders";
import { store } from "../store";

const V1_BASE = "https://fdcav.lasso.io/api/v1";
const EVENT_TTL = 600;
/** How many event and client reads run at once. Kept small so Lasso is not flooded. */
export const NAME_LOOKUP_LIMIT = 6;

export function lassoV1Base(): string {
  return (process.env.LASSO_V1_BASE?.trim() || V1_BASE).replace(/\/$/, "");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function named(record: Record<string, unknown>): string {
  return text(record.name) || text(record.company_name) || text(record.display_name) || text(record.title);
}

function unwrap(body: unknown): Record<string, unknown> | null {
  const record = asRecord(body);
  if (!record) return null;
  const data = asRecord(record.data);
  if (data && (named(data) || data.id != null || data.client != null)) return data;
  return record;
}

export type EventInfo = { name: string; clientId: string; clientName: string };

export function readEventInfo(body: unknown): EventInfo | null {
  const record = unwrap(body);
  if (!record) return null;
  const name = named(record);
  const client = record.client;
  if (client && typeof client === "object" && !Array.isArray(client)) {
    const row = client as Record<string, unknown>;
    const clientName = named(row);
    const clientId = text(row.id);
    if (!name && !clientName) return null;
    return { name, clientId, clientName };
  }
  const clientId = text(client);
  if (!name && !clientId) return null;
  return { name, clientId: /^\d+$/.test(clientId) ? clientId : "", clientName: "" };
}

export function readClientName(body: unknown): string {
  const record = unwrap(body);
  if (!record) return "";
  return named(record);
}

type Getter = (url: string) => Promise<LassoPage | null>;

async function cachedJson(key: string): Promise<unknown | undefined> {
  const raw = await store.get(key);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

async function remember(key: string, value: unknown): Promise<void> {
  await store.set(key, JSON.stringify(value), EVENT_TTL);
}

async function loadOne(id: string, path: "events" | "clients", get: Getter): Promise<LassoPage | null> {
  const key = `warehouse:lasso:${path}:v1:${id}`;
  const cached = await cachedJson(key);
  if (cached && typeof cached === "object" && cached && "status" in cached) {
    const row = cached as { status?: number; body?: unknown };
    if (typeof row.status === "number") return { status: row.status, body: row.body ?? null };
  }
  try {
    const page = await get(`${lassoV1Base()}/${path}/${encodeURIComponent(id)}`);
    if (!page) return null;
    if (page.status >= 200 && page.status < 300) await remember(key, { status: page.status, body: page.body });
    return page;
  } catch {
    return null;
  }
}

async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      await run(items[current]);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
}

/** Fills event titles and client names. A failed lookup leaves the order name in place. */
export async function attachEvents(orders: WarehouseOrder[], get: Getter = (url) => lassoRequest(url, { method: "GET" })): Promise<WarehouseOrder[]> {
  const ids = [...new Set(orders.map((order) => order.eventId).filter(Boolean))];
  const byId = new Map<string, EventInfo>();
  await pool(ids, NAME_LOOKUP_LIMIT, async (id) => {
    const page = await loadOne(id, "events", get);
    if (!page || page.status < 200 || page.status >= 300) return;
    const info = readEventInfo(page.body);
    if (!info) return;
    if (info.clientId && !info.clientName) {
      const clientPage = await loadOne(info.clientId, "clients", get);
      if (clientPage && clientPage.status >= 200 && clientPage.status < 300) {
        info.clientName = readClientName(clientPage.body);
      }
    }
    byId.set(id, info);
  });
  return orders.map((order) => {
    const info = order.eventId ? byId.get(order.eventId) : undefined;
    if (!info) return order;
    return {
      ...order,
      eventName: info.name || order.eventName,
      client: info.clientName || order.client,
    };
  });
}
