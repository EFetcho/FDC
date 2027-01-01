import { after } from "next/server";
import { store } from "../store";

export const CABLE_ORDERS_KEY = "cables:lasso:orders:v1";
export const CABLE_ORDERS_STALE_KEY = "cables:lasso:orders:stale:v1";
export const CABLE_LIST_KEY = "cables:shows:v1";
export const CABLE_LIST_STALE_KEY = "cables:shows:stale:v1";
export const CABLE_LIST_LOCK = "cables:shows:lock:v1";
/** Fresh window matches the warehouse job list. A background refresh fills the next open. */
export const CABLE_LIST_TTL = 180;
export const CABLE_STALE_TTL = 60 * 60 * 24;
export const CABLE_DETAIL_TTL = 180;

export type CableCache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del?(key: string): Promise<void>;
  setNx?(key: string, value: string, ttlSeconds: number): Promise<boolean>;
};

export type DeferFn = (work: () => Promise<void>) => void;

export function cableDetailKey(orderId: string, stale = false): string {
  return `cables:show:${stale ? "stale:" : ""}v1:${orderId}`;
}

export function deferAfterResponse(work: () => Promise<void>): void {
  const safe = () =>
    work().catch((error) => {
      console.error("Cable package refresh failed", error instanceof Error ? error.message : error);
    });
  try {
    after(safe);
  } catch (error) {
    console.error("Cable package refresh could not be deferred", error instanceof Error ? error.message : error);
    void safe();
  }
}

export function liveCache(): CableCache {
  return store;
}
