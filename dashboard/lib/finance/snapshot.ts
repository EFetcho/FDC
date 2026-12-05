import { demoMode } from "../config";
import { UserFacingError } from "../errors";
import { store } from "../store";
import fixture from "../../fixtures/finance-snapshot.json";
import { parseFinanceSnapshot } from "./parse";
import { FINANCE_REDIS_KEY, type FinanceSnapshot } from "./types";

export type FinanceLoad =
  | { status: "ready"; snapshot: FinanceSnapshot; sample: boolean }
  | { status: "empty" }
  | { status: "error"; message: string };

export function sampleFinanceSnapshot(): FinanceSnapshot {
  return parseFinanceSnapshot(fixture);
}

/** A missing snapshot uses the checked-in sample in local dev and DEMO_MODE. Production shows an empty state. */
export function usesSampleSnapshot(stored: boolean, env: { demo: boolean; production: boolean }): boolean {
  if (stored) return false;
  if (env.demo) return true;
  return !env.production;
}

/** Redis is required in production. DEMO_MODE and local dev still show the sample if the store cannot be read. */
export function sampleAfterStoreError(env: { demo: boolean; production: boolean }): boolean {
  return env.demo || !env.production;
}

export async function loadFinance(): Promise<FinanceLoad> {
  let raw: string | null;
  try {
    raw = await store.get(FINANCE_REDIS_KEY);
  } catch (error) {
    if (sampleAfterStoreError({ demo: demoMode(), production: process.env.NODE_ENV === "production" })) {
      return { status: "ready", snapshot: sampleFinanceSnapshot(), sample: true };
    }
    const message = error instanceof UserFacingError ? error.message : "The financial snapshot could not be loaded.";
    return { status: "error", message };
  }
  const env = { demo: demoMode(), production: process.env.NODE_ENV === "production" };
  if (!raw) {
    if (usesSampleSnapshot(false, env)) {
      return { status: "ready", snapshot: sampleFinanceSnapshot(), sample: true };
    }
    return { status: "empty" };
  }
  try {
    return { status: "ready", snapshot: parseFinanceSnapshot(JSON.parse(raw) as unknown), sample: false };
  } catch {
    return { status: "error", message: "The financial snapshot in the data store could not be read." };
  }
}

export async function saveFinanceSnapshot(snapshot: FinanceSnapshot): Promise<void> {
  await store.set(FINANCE_REDIS_KEY, JSON.stringify(snapshot));
}
