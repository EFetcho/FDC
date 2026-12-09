import { UserFacingError } from "./errors";
import { googleFetch } from "./google";
import { TIME_ZONE, addDays, dateKey, eventTimeLabel, formatDayLabel, zonedDateTime, zonedParts } from "./time";
import type { CalendarEvent, DayGroup } from "./types";

type GCalPerson = { email?: string; self?: boolean; responseStatus?: string };

type GCalEvent = {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  organizer?: GCalPerson;
  attendees?: GCalPerson[];
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
};

/**
 * Today, tomorrow, and the day after, as calendar days in America/Indiana/Indianapolis.
 * Day headings on the page are civil dates, so a rolling 72-hour cut would split
 * the last morning off the day it belongs to.
 */
export const CALENDAR_DAYS = 3;

/** Eric's schedule, including Lasso sync, lives on this primary calendar. */
export const OWNER_CALENDAR_ID = "fetcho@firstduecom.com";

/** Calendar id to query. Eric's two sign-in addresses share one schedule. Anyone else uses their own. */
export function ownerCalendarId(email: string): string {
  const me = email.trim().toLowerCase();
  if (me === "fetcho@fdcav.com" || me === OWNER_CALENDAR_ID) return OWNER_CALENDAR_ID;
  return me;
}

export function isLassoEvent(title: string | undefined): boolean {
  return (title ?? "").trimStart().startsWith("[Lasso]");
}

export type MineEvent = {
  organizer?: { email?: string; self?: boolean };
  attendees?: { email?: string; self?: boolean; responseStatus?: string }[];
};

/** Organizer, or an attendee on this account who has not declined. */
export function eventIsMine(event: MineEvent, email: string): boolean {
  const me = email.trim().toLowerCase();
  const organizer = event.organizer;
  if (organizer?.self) return true;
  if (organizer?.email && organizer.email.trim().toLowerCase() === me) return true;
  for (const person of event.attendees ?? []) {
    const mine = person.self === true || person.email?.trim().toLowerCase() === me;
    if (!mine) continue;
    return person.responseStatus !== "declined";
  }
  return false;
}

/**
 * Keep events on the owner's primary calendar that he is still on.
 * Lasso writes `[Lasso] ...` onto that calendar without putting him in the guest list.
 */
export function includeCalendarEvent(event: MineEvent & { summary?: string }, email: string): boolean {
  if (isLassoEvent(event.summary)) return true;
  if (eventIsMine(event, email)) return true;
  const owner = ownerCalendarId(email);
  if (owner !== email.trim().toLowerCase()) return eventIsMine(event, owner);
  return false;
}

/** First and last civil day an event occupies. All-day ends from Google are exclusive. */
export function eventSpan(event: Pick<CalendarEvent, "start" | "end" | "allDay">): [string, string] {
  if (event.allDay) {
    const start = event.start.slice(0, 10);
    const endRaw = (event.end || event.start).slice(0, 10);
    const last = endRaw > start ? addDays(endRaw, -1) : start;
    return [start, last < start ? start : last];
  }
  const start = dateKey(new Date(event.start));
  const end = new Date(event.end || event.start);
  if (Number.isNaN(end.getTime())) return [start, start];
  const endKey = dateKey(end);
  const parts = zonedParts(end);
  const endsAtMidnight = parts.hour === "00" && parts.minute === "00" && parts.second === "00";
  const last = endsAtMidnight && endKey > start ? addDays(endKey, -1) : endKey;
  return [start, last < start ? start : last];
}

export function groupEvents(events: CalendarEvent[], now = new Date()): DayGroup[] {
  const today = dateKey(now);
  const end = addDays(today, CALENDAR_DAYS - 1);
  const buckets = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const [start, last] = eventSpan(event);
    const from = start < today ? today : start;
    const to = last > end ? end : last;
    if (from > to) continue;
    for (let key = from; key <= to; key = addDays(key, 1)) {
      const list = buckets.get(key) ?? [];
      list.push(event);
      buckets.set(key, list);
    }
  }
  return [...buckets.keys()]
    .sort()
    .map((key) => ({
      date: key,
      label: formatDayLabel(key, today),
      events: (buckets.get(key) ?? []).sort((a, b) => {
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return a.start.localeCompare(b.start);
      }),
    }));
}

/** timeMin inclusive, timeMax exclusive: today and the next two civil days. */
export function calendarWindow(now = new Date()): { timeMin: string; timeMax: string } {
  const today = dateKey(now, TIME_ZONE);
  return {
    timeMin: zonedDateTime(today, 0, 0, TIME_ZONE).toISOString(),
    timeMax: zonedDateTime(addDays(today, CALENDAR_DAYS), 0, 0, TIME_ZONE).toISOString(),
  };
}

/** One calendar, one window. This never lists the calendars the account has checked. */
export function calendarEventsUrl(email: string, now = new Date()): string {
  return calendarEventsUrlFor(ownerCalendarId(email), now);
}

export function calendarEventsUrlFor(calendarId: string, now = new Date()): string {
  const { timeMin, timeMax } = calendarWindow(now);
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "80",
    timeZone: TIME_ZONE,
  });
  const id = encodeURIComponent(calendarId.trim().toLowerCase());
  return `https://www.googleapis.com/calendar/v3/calendars/${id}/events?${params}`;
}

export async function loadCalendar(email: string): Promise<{ days: DayGroup[]; count: number }> {
  const now = new Date();
  const calendarId = ownerCalendarId(email);
  try {
    return await loadCalendarFrom(email, calendarId, now);
  } catch (error) {
    const own = email.trim().toLowerCase();
    if (calendarId !== own && error instanceof UserFacingError && (error.status === 403 || error.status === 404)) {
      return loadCalendarFrom(email, own, now);
    }
    throw error;
  }
}

async function loadCalendarFrom(
  email: string,
  calendarId: string,
  now: Date,
): Promise<{ days: DayGroup[]; count: number }> {
  const response = await googleFetch(email, calendarEventsUrlFor(calendarId, now), { method: "GET" });
  const json = (await response.json()) as { items?: GCalEvent[] };
  const events = (json.items ?? [])
    .filter((event) => event.status !== "cancelled" && event.id && includeCalendarEvent(event, email))
    .map((event) => toEvent(event));
  const days = groupEvents(events, now);
  const count = days.reduce((sum, day) => sum + day.events.length, 0);
  return { days, count };
}

function toEvent(event: GCalEvent): CalendarEvent {
  const allDay = Boolean(event.start?.date && !event.start?.dateTime);
  const start = event.start?.dateTime || event.start?.date || "";
  const end = event.end?.dateTime || event.end?.date || start;
  return {
    id: event.id!,
    title: event.summary?.trim() || "(no title)",
    start,
    end,
    allDay,
    location: event.location?.trim() || undefined,
    calendar: "",
    link: event.htmlLink,
  };
}

export { eventTimeLabel };
