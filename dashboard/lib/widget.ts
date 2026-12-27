import { createHash, timingSafeEqual } from "crypto";
import { eventSpan, loadCalendar } from "./calendar";
import { allowedEmails, demoMode } from "./config";
import { demoDashboard } from "./demo";
import { loadDrafts, loadFollowUps } from "./gmail";
import { companySignInAddress } from "./permissions";
import { addDays, dateKey, eventTimeLabel, TIME_ZONE, zonedDateTime } from "./time";
import { loadTasks } from "./todoist";
import type { CalendarEvent, DayGroup, FollowUpItem, TaskItem } from "./types";

export const WIDGET_DASHBOARD_URL = "https://dash.firstduecom.com";
export const WIDGET_CACHE_HEADERS = { "Cache-Control": "private, no-store" } as const;
export const WIDGET_OWNER_EMAIL = "fetcho@firstduecom.com";

export type WidgetAuthStatus = "ok" | "unconfigured" | "unauthorized";

export type WidgetEvent = {
  title: string;
  timeLabel: string;
  isAllDay: boolean;
  location?: string;
};

export type WidgetFollowUp = {
  subject: string;
  fromName: string;
  dateLabel: string;
};

export type WidgetTask = {
  title: string;
  dueLabel?: string;
};

export type WidgetTodayPayload = {
  updatedAt: string;
  dashboardUrl: string;
  counts: { events: number; tasks: number; drafts: number; followUps: number };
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

function toWidgetEvent(event: CalendarEvent, now: Date): WidgetEvent {
  const item: WidgetEvent = {
    title: event.title,
    timeLabel: widgetEventTimeLabel(event, now),
    isAllDay: event.allDay,
  };
  if (event.location) item.location = event.location;
  return item;
}

function toWidgetFollowUp(item: FollowUpItem): WidgetFollowUp {
  return {
    subject: item.subject,
    fromName: item.from,
    dateLabel: item.dateLabel,
  };
}

function toWidgetTask(item: TaskItem): WidgetTask {
  const task: WidgetTask = { title: item.content };
  if (item.dueLabel) task.dueLabel = item.dueLabel;
  return task;
}

async function settle<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (error) {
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
    counts: {
      events: input.calendar.count,
      tasks: input.tasks.length,
      drafts: input.drafts.length,
      followUps: input.followUps.length,
    },
    nextEvents: upcoming.slice(0, 2).map((event) => toWidgetEvent(event, now)),
    topFollowUps: input.followUps.slice(0, 2).map(toWidgetFollowUp),
    topTasks: input.tasks.slice(0, 2).map(toWidgetTask),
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
