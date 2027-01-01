import { after } from "next/server";
import { loadCalendar } from "./calendar";
import { demoDashboard } from "./demo";
import { friendlyError } from "./errors";
import { loadDrafts, loadFollowUps } from "./gmail";
import { store } from "./store";
import { dateKey, formatLongDate, formatUpdated } from "./time";
import { loadTasks } from "./todoist";
import type { DashboardData, Session } from "./types";

export const DASHBOARD_FRESH_TTL = 120;
export const DASHBOARD_STALE_TTL = 20 * 60;
const DASHBOARD_LOCK_TTL = 30;

export type DashboardCache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
};

export type DashboardLoaders = {
  loadCalendar: typeof loadCalendar;
  loadTasks: typeof loadTasks;
  loadDrafts: typeof loadDrafts;
  loadFollowUps: typeof loadFollowUps;
};

const defaultLoaders: DashboardLoaders = {
  loadCalendar,
  loadTasks,
  loadDrafts,
  loadFollowUps,
};

const refreshing = new Set<string>();

export function dashboardFreshKey(email: string): string {
  return `dashboard:home:v1:${email.trim().toLowerCase()}`;
}

export function dashboardStaleKey(email: string): string {
  return `dashboard:home:stale:v1:${email.trim().toLowerCase()}`;
}

function dashboardLockKey(email: string): string {
  return `dashboard:home:lock:v1:${email.trim().toLowerCase()}`;
}

function section<T extends object>(label: string, fallback: string, fn: () => Promise<T>): Promise<T & { error?: string }> {
  const blank = label === "calendar" ? { days: [], count: 0 } : { items: [] };
  return fn().then(
    (data) => data as T & { error?: string },
    (error: unknown) =>
      ({ ...blank, error: friendlyError(error, fallback) }) as unknown as T & { error?: string },
  );
}

function keepLastGood<T extends { error?: string }>(
  next: T,
  previous: T | undefined,
  kept: (value: T) => boolean,
  warning: string,
): T {
  if (!next.error || !previous || !kept(previous)) return next;
  return { ...previous, error: `${next.error} ${warning}` };
}

function parseDashboard(raw: string | null): DashboardData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DashboardData;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.email !== "string" || typeof parsed.todayKey !== "string") return null;
    if (!parsed.calendar || !parsed.tasks || !parsed.drafts || !parsed.followups) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function readCached(cache: DashboardCache, key: string): Promise<DashboardData | null> {
  try {
    return parseDashboard(await cache.get(key));
  } catch (error) {
    console.error("Dashboard cache read failed", error instanceof Error ? error.message : error);
    return null;
  }
}

async function writeCached(cache: DashboardCache, email: string, data: DashboardData, fresh: boolean): Promise<void> {
  const body = JSON.stringify(data);
  try {
    if (fresh) await cache.set(dashboardFreshKey(email), body, DASHBOARD_FRESH_TTL);
    await cache.set(dashboardStaleKey(email), body, DASHBOARD_STALE_TTL);
  } catch (error) {
    console.error("Dashboard cache write failed", error instanceof Error ? error.message : error);
  }
}

function deferRefresh(work: () => Promise<void>): void {
  const safe = () =>
    work().catch((error) => {
      console.error("Dashboard refresh failed", error instanceof Error ? error.message : error);
    });
  try {
    after(safe);
  } catch {
    void safe();
  }
}

export async function loadDashboard(
  session: Session,
  loaders: DashboardLoaders = defaultLoaders,
  previous: DashboardData | null = null,
): Promise<DashboardData> {
  if (session.demo) return demoDashboard(session.name || "Eric");
  const email = session.email;
  const now = new Date();
  const [calendar, tasks, drafts, followups] = await Promise.all([
    section("calendar", "Calendar could not be loaded.", () => loaders.loadCalendar(email)),
    section("tasks", "Tasks could not be loaded.", async () => ({ items: await loaders.loadTasks() })),
    section("drafts", "Drafts could not be loaded.", async () => ({ items: await loaders.loadDrafts(email) })),
    section("followups", "Follow-ups could not be loaded.", async () => ({ items: await loaders.loadFollowUps(email) })),
  ]);
  return {
    demo: false,
    email,
    name: session.name || email,
    todayKey: dateKey(now),
    todayLabel: formatLongDate(now),
    updatedLabel: formatUpdated(now),
    calendar: keepLastGood(calendar, previous?.calendar, (value) => value.days.length > 0, "Showing the last saved calendar."),
    tasks: keepLastGood(tasks, previous?.tasks, (value) => value.items.length > 0, "Showing the last saved tasks."),
    drafts: keepLastGood(drafts, previous?.drafts, (value) => value.items.length > 0, "Showing the last saved drafts."),
    followups: keepLastGood(
      followups,
      previous?.followups,
      (value) => value.items.length > 0,
      "Showing the last saved follow-ups.",
    ),
    projects: { items: [] },
  };
}

function dashboardComplete(data: DashboardData): boolean {
  return !data.calendar.error && !data.tasks.error && !data.drafts.error && !data.followups.error;
}

async function refreshDashboard(
  session: Session,
  cache: DashboardCache,
  loaders: DashboardLoaders,
): Promise<DashboardData> {
  const email = session.email;
  const stale = await readCached(cache, dashboardStaleKey(email));
  let locked = false;
  try {
    locked = await cache.setNx(dashboardLockKey(email), "1", DASHBOARD_LOCK_TTL);
  } catch (error) {
    console.error("Dashboard cache lock failed", error instanceof Error ? error.message : error);
  }
  if (!locked && stale) return stale;
  try {
    const data = await loadDashboard(session, loaders, stale);
    await writeCached(cache, email, data, dashboardComplete(data));
    return data;
  } finally {
    if (locked) {
      try {
        await cache.del(dashboardLockKey(email));
      } catch {
        // Lock expires on its own.
      }
    }
  }
}

function scheduleDashboardRefresh(session: Session, cache: DashboardCache, loaders: DashboardLoaders, defer?: (work: () => Promise<void>) => void): void {
  const key = dashboardFreshKey(session.email);
  if (refreshing.has(key)) return;
  refreshing.add(key);
  const run = async () => {
    try {
      await refreshDashboard(session, cache, loaders);
    } finally {
      refreshing.delete(key);
    }
  };
  (defer ?? deferRefresh)(run);
}

/** Serve the home dashboard from cache when possible, then refresh in the background. */
export async function loadCachedDashboard(
  session: Session,
  options: {
    refresh?: boolean;
    cache?: DashboardCache;
    loaders?: DashboardLoaders;
    defer?: (work: () => Promise<void>) => void;
  } = {},
): Promise<DashboardData> {
  if (session.demo) return demoDashboard(session.name || "Eric");
  const cache = options.cache ?? store;
  const loaders = options.loaders ?? defaultLoaders;
  if (options.refresh) {
    const stale = await readCached(cache, dashboardStaleKey(session.email));
    const data = await loadDashboard(session, loaders, stale);
    await writeCached(cache, session.email, data, dashboardComplete(data));
    return data;
  }
  const fresh = await readCached(cache, dashboardFreshKey(session.email));
  if (fresh) {
    scheduleDashboardRefresh(session, cache, loaders, options.defer);
    return fresh;
  }
  const stale = await readCached(cache, dashboardStaleKey(session.email));
  if (stale) {
    scheduleDashboardRefresh(session, cache, loaders, options.defer);
    return stale;
  }
  const data = await loadDashboard(session, loaders, null);
  await writeCached(cache, session.email, data, dashboardComplete(data));
  return data;
}
