import { createHash, timingSafeEqual } from "crypto";
import { eventSpan, loadCalendar } from "./calendar";
import { allowedEmails, demoMode } from "./config";
import { demoDashboard } from "./demo";
import { UserFacingError } from "./errors";
import { loadDrafts, loadFollowUps } from "./gmail";
import { companySignInAddress } from "./permissions";
import { store } from "./store";
import { addDays, dateKey, eventTimeLabel, TIME_ZONE, zonedDateTime } from "./time";
import { loadTasks } from "./todoist";
import type { CalendarEvent, DayGroup, FollowUpItem, TaskItem } from "./types";

export const WIDGET_DASHBOARD_URL = "https://dash.firstduecom.com";
export const WIDGET_CACHE_HEADERS = { "Cache-Control": "private, no-store" } as const;
export const WIDGET_OWNER_EMAIL = "fetcho@firstduecom.com";
export const WIDGET_URLS = {
  dashboard: WIDGET_DASHBOARD_URL,
  calendar: `${WIDGET_DASHBOARD_URL}/#calendar`,
  tasks: `${WIDGET_DASHBOARD_URL}/#tasks`,
  drafts: `${WIDGET_DASHBOARD_URL}/#drafts`,
  followUps: `${WIDGET_DASHBOARD_URL}/#followups`,
} as const;
const FOLLOW_UP_STALE_MS = 48 * 60 * 60 * 1000;
/** Upcoming calendar items returned by `/api/widget/today`. */
export const WIDGET_NEXT_EVENTS_LIMIT = 8;
/** Follow-ups returned by `/api/widget/today`. Smaller widgets slice this list client-side. */
export const WIDGET_TOP_FOLLOW_UPS_LIMIT = 8;
/** Tasks returned by `/api/widget/today`. Smaller widgets slice this list client-side. */
export const WIDGET_TOP_TASKS_LIMIT = 10;

export const WIDGET_TODAY_FRESH_KEY = "widget:today:v1";
export const WIDGET_TODAY_STALE_KEY = "widget:today:stale:v1";
export const WIDGET_TODAY_LOCK_KEY = "widget:today:lock:v1";
/** Fresh assembled payload. Multiple devices refreshing in the same minute reuse this. */
export const WIDGET_TODAY_FRESH_TTL = 120;
/** Last good payload kept longer so a Gmail rate-limit can still serve the widget. */
export const WIDGET_TODAY_STALE_TTL = 20 * 60;
const WIDGET_TODAY_LOCK_TTL = 30;
const WIDGET_TODAY_WAIT_MS = 150;
const WIDGET_TODAY_WAIT_TRIES = 20;

export type WidgetAuthStatus = "ok" | "unconfigured" | "unauthorized";

export type WidgetEvent = {
  title: string;
  timeLabel: string;
  isAllDay: boolean;
  isToday: boolean;
  location?: string;
};

export type WidgetFollowUp = {
  subject: string;
  fromName: string;
  dateLabel: string;
  gmailUrl: string;
  isStale: boolean;
};

export type WidgetTask = {
  title: string;
  dueLabel?: string;
  isOverdue: boolean;
};

export type WidgetTodayPayload = {
  updatedAt: string;
  dashboardUrl: string;
  urls: typeof WIDGET_URLS;
  counts: { events: number; tasks: number; drafts: number; followUps: number; overdueTasks: number };
  nextEvents: WidgetEvent[];
  topFollowUps: WidgetFollowUp[];
  topTasks: WidgetTask[];
};

export type WidgetLoaders = {
  loadCalendar: (email: string) => Promise<{ days: DayGroup[]; count: number }>;
  loadTasks: () => Promise<TaskItem[]>;
  loadDrafts: (email: string) => Promise<unknown[]>;
  loadFollowUps: (email: string) => Promise<FollowUpItem[]>;
};

const defaultLoaders: WidgetLoaders = {
  loadCalendar,
  loadTasks,
  loadDrafts,
  loadFollowUps,
};

export type WidgetCache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
};

const inflightGlobal = globalThis as unknown as { __fdcWidgetToday?: Promise<WidgetTodayPayload> };

/** SHA-256 both sides so timingSafeEqual always sees equal-length buffers. */
export function widgetTokensEqual(provided: string, expected: string): boolean {
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export function widgetAuthStatus(header: string | null, secret: string | undefined): WidgetAuthStatus {
  const expected = secret?.trim() ?? "";
  if (!expected) return "unconfigured";
  const token = header?.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token || !widgetTokensEqual(token, expected)) return "unauthorized";
  return "ok";
}

/** Operations owner whose stored Google refresh token the widget reuses. */
export function widgetOwnerEmail(): string {
  const emails = allowedEmails()
    .map((email) => companySignInAddress(email) ?? email.trim().toLowerCase())
    .filter(Boolean);
  if (emails.includes(WIDGET_OWNER_EMAIL)) return WIDGET_OWNER_EMAIL;
  return emails[0] || WIDGET_OWNER_EMAIL;
}

export function uniqueCalendarEvents(days: DayGroup[]): CalendarEvent[] {
  const seen = new Set<string>();
  const events: CalendarEvent[] = [];
  for (const day of days) {
    for (const event of day.events) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      events.push(event);
    }
  }
  return events;
}

export function eventIsUpcoming(event: CalendarEvent, now: Date): boolean {
  if (event.allDay) {
    const [, last] = eventSpan(event);
    return last >= dateKey(now);
  }
  const end = new Date(event.end || event.start);
  if (Number.isNaN(end.getTime())) {
    const start = new Date(event.start);
    return !Number.isNaN(start.getTime()) && start.getTime() >= now.getTime();
  }
  return end.getTime() > now.getTime();
}

export function widgetEventTimeLabel(event: CalendarEvent, now = new Date()): string {
  const base = eventTimeLabel(event.start, event.end, event.allDay);
  const startKey = event.allDay ? event.start.slice(0, 10) : dateKey(new Date(event.start));
  const today = dateKey(now);
  if (!startKey || startKey === today) return base;
  if (startKey === addDays(today, 1)) return `Tomorrow · ${base}`;
  const pretty = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(event.allDay ? zonedDateTime(startKey, 12) : new Date(event.start));
  return `${pretty} · ${base}`;
}

export function eventIsToday(event: CalendarEvent, now: Date): boolean {
  const today = dateKey(now);
  const [start, last] = eventSpan(event);
  return start <= today && last >= today;
}

export function followUpIsStale(item: FollowUpItem, now: Date): boolean {
  if (!item.receivedAt) return false;
  const received = new Date(item.receivedAt);
  if (Number.isNaN(received.getTime())) return false;
  return now.getTime() - received.getTime() > FOLLOW_UP_STALE_MS;
}

function toWidgetEvent(event: CalendarEvent, now: Date): WidgetEvent {
  const item: WidgetEvent = {
    title: event.title,
    timeLabel: widgetEventTimeLabel(event, now),
    isAllDay: event.allDay,
    isToday: eventIsToday(event, now),
  };
  if (event.location) item.location = event.location;
  return item;
}

function toWidgetFollowUp(item: FollowUpItem, now: Date): WidgetFollowUp {
  return {
    subject: item.subject,
    fromName: item.from,
    dateLabel: item.dateLabel,
    gmailUrl: item.iosLink || item.link,
    isStale: followUpIsStale(item, now),
  };
}

function toWidgetTask(item: TaskItem): WidgetTask {
  const task: WidgetTask = { title: item.content, isOverdue: item.overdue };
  if (item.dueLabel) task.dueLabel = item.dueLabel;
  return task;
}

export function isWidgetRateLimitError(error: unknown): boolean {
  return error instanceof UserFacingError && error.status === 429;
}

async function settle<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isWidgetRateLimitError(error)) throw error;
    console.error("Widget source failed", error instanceof Error ? error.message : error);
    return fallback;
  }
}

export function shapeWidgetToday(input: {
  now?: Date;
  calendar: { days: DayGroup[]; count: number };
  tasks: TaskItem[];
  drafts: unknown[];
  followUps: FollowUpItem[];
}): WidgetTodayPayload {
  const now = input.now ?? new Date();
  const upcoming = uniqueCalendarEvents(input.calendar.days).filter((event) => eventIsUpcoming(event, now));
  return {
    updatedAt: now.toISOString(),
    dashboardUrl: WIDGET_DASHBOARD_URL,
    urls: WIDGET_URLS,
    counts: {
      events: input.calendar.count,
      tasks: input.tasks.length,
      drafts: input.drafts.length,
      followUps: input.followUps.length,
      overdueTasks: input.tasks.filter((task) => task.overdue).length,
    },
    nextEvents: upcoming.slice(0, WIDGET_NEXT_EVENTS_LIMIT).map((event) => toWidgetEvent(event, now)),
    topFollowUps: input.followUps.slice(0, WIDGET_TOP_FOLLOW_UPS_LIMIT).map((item) => toWidgetFollowUp(item, now)),
    topTasks: input.tasks.slice(0, WIDGET_TOP_TASKS_LIMIT).map(toWidgetTask),
  };
}

export async function loadWidgetToday(
  loaders: WidgetLoaders = defaultLoaders,
  now = new Date(),
): Promise<WidgetTodayPayload> {
  if (demoMode()) {
    const demo = demoDashboard("Eric");
    return shapeWidgetToday({
      now,
      calendar: demo.calendar,
      tasks: demo.tasks.items,
      drafts: demo.drafts.items,
      followUps: demo.followups.items,
    });
  }

  const email = widgetOwnerEmail();
  const [calendar, tasks, drafts, followUps] = await Promise.all([
    settle(() => loaders.loadCalendar(email), { days: [], count: 0 }),
    settle(() => loaders.loadTasks(), []),
    settle(() => loaders.loadDrafts(email), []),
    settle(() => loaders.loadFollowUps(email), []),
  ]);

  return shapeWidgetToday({ now, calendar, tasks, drafts, followUps });
}

function parseWidgetToday(raw: string | null): WidgetTodayPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WidgetTodayPayload>;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.updatedAt !== "string" || typeof parsed.dashboardUrl !== "string") return null;
    if (!parsed.counts || typeof parsed.counts !== "object") return null;
    if (!Array.isArray(parsed.nextEvents) || !Array.isArray(parsed.topFollowUps) || !Array.isArray(parsed.topTasks)) {
      return null;
    }
    return parsed as WidgetTodayPayload;
  } catch {
    return null;
  }
}

async function readCached(cache: WidgetCache, key: string): Promise<WidgetTodayPayload | null> {
  try {
    return parseWidgetToday(await cache.get(key));
  } catch (error) {
    console.error("Widget cache read failed", error instanceof Error ? error.message : error);
    return null;
  }
}

async function writeCached(cache: WidgetCache, payload: WidgetTodayPayload): Promise<void> {
  const body = JSON.stringify(payload);
  try {
    await cache.set(WIDGET_TODAY_FRESH_KEY, body, WIDGET_TODAY_FRESH_TTL);
    await cache.set(WIDGET_TODAY_STALE_KEY, body, WIDGET_TODAY_STALE_TTL);
  } catch (error) {
    console.error("Widget cache write failed", error instanceof Error ? error.message : error);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFresh(cache: WidgetCache): Promise<WidgetTodayPayload | null> {
  for (let attempt = 0; attempt < WIDGET_TODAY_WAIT_TRIES; attempt++) {
    await sleep(WIDGET_TODAY_WAIT_MS);
    const fresh = await readCached(cache, WIDGET_TODAY_FRESH_KEY);
    if (fresh) return fresh;
  }
  return null;
}

async function refreshWidgetToday(
  loaders: WidgetLoaders,
  now: Date,
  cache: WidgetCache,
): Promise<WidgetTodayPayload> {
  const stale = await readCached(cache, WIDGET_TODAY_STALE_KEY);
  let locked = false;
  try {
    locked = await cache.setNx(WIDGET_TODAY_LOCK_KEY, "1", WIDGET_TODAY_LOCK_TTL);
  } catch (error) {
    console.error("Widget cache lock failed", error instanceof Error ? error.message : error);
  }

  if (!locked) {
    const waited = await waitForFresh(cache);
    if (waited) return waited;
    if (stale) return stale;
  }

  try {
    const payload = await loadWidgetToday(loaders, now);
    await writeCached(cache, payload);
    return payload;
  } catch (error) {
    const fallback = stale ?? (await readCached(cache, WIDGET_TODAY_STALE_KEY));
    if (fallback) {
      console.error(
        "Widget today refresh failed; serving stale payload",
        error instanceof Error ? error.message : error,
      );
      return fallback;
    }
    throw error;
  } finally {
    if (locked) {
      try {
        await cache.del(WIDGET_TODAY_LOCK_KEY);
      } catch {
        // Lock expires on its own.
      }
    }
  }
}

/** Drop the in-process refresh coalescing slot. Tests use this between cases. */
export function resetWidgetTodayInflight(): void {
  delete inflightGlobal.__fdcWidgetToday;
}

/**
 * Serve `/api/widget/today` from a short Redis cache.
 * Concurrent refreshes share one in-flight load. If Gmail rate-limits a refresh,
 * the last good payload is returned instead of failing.
 */
export async function loadCachedWidgetToday(
  loaders: WidgetLoaders = defaultLoaders,
  now = new Date(),
  cache: WidgetCache = store,
): Promise<WidgetTodayPayload> {
  const fresh = await readCached(cache, WIDGET_TODAY_FRESH_KEY);
  if (fresh) return fresh;

  const pending = inflightGlobal.__fdcWidgetToday;
  if (pending) return pending;

  // Assign the slot before the refresh starts so a second caller in the same
  // turn joins this load instead of starting another Gmail fetch.
  const work = Promise.resolve()
    .then(() => refreshWidgetToday(loaders, now, cache))
    .finally(() => {
      if (inflightGlobal.__fdcWidgetToday === work) delete inflightGlobal.__fdcWidgetToday;
    });
  inflightGlobal.__fdcWidgetToday = work;
  return work;
}
