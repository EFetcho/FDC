import assert from "node:assert/strict";
import test from "node:test";
import { calendarEventsUrl, eventIsMine, groupEvents, includeCalendarEvent, ownerCalendarId } from "./calendar.ts";
import type { CalendarEvent } from "./types.ts";

const ME = "fetcho@firstduecom.com";

function event(id: string, start: string, allDay = false): CalendarEvent {
  return {
    id,
    title: id,
    start,
    end: start,
    allDay,
    calendar: "",
  };
}

test("calendar query is Eric's primary calendar for today and the next two Indianapolis days", () => {
  assert.equal(ownerCalendarId("Fetcho@firstduecom.com"), "fetcho@firstduecom.com");
  assert.equal(ownerCalendarId("fetcho@fdcav.com"), "fetcho@firstduecom.com");
  assert.equal(ownerCalendarId("alex@firstduecom.com"), "alex@firstduecom.com");

  const winter = new URL(calendarEventsUrl("fetcho@fdcav.com", new Date("2026-11-14T15:00:00Z")));
  assert.equal(decodeURIComponent(winter.pathname), "/calendar/v3/calendars/fetcho@firstduecom.com/events");
  assert.equal(winter.searchParams.get("timeMin"), "2026-11-14T05:00:00.000Z");
  assert.equal(winter.searchParams.get("timeMax"), "2026-11-17T05:00:00.000Z");
  assert.equal(winter.searchParams.get("timeZone"), "America/Indiana/Indianapolis");
  assert.equal(winter.searchParams.get("singleEvents"), "true");
  assert.equal(winter.href.includes("calendarList"), false);

  const late = new URL(calendarEventsUrl("fetcho@firstduecom.com", new Date("2026-11-14T03:30:00Z")));
  assert.equal(late.searchParams.get("timeMin"), "2026-11-13T05:00:00.000Z");
  assert.equal(late.searchParams.get("timeMax"), "2026-11-16T05:00:00.000Z");

  const summer = new URL(calendarEventsUrl("fetcho@firstduecom.com", new Date("2026-07-14T15:00:00Z")));
  assert.equal(summer.searchParams.get("timeMin"), "2026-07-14T04:00:00.000Z");
  assert.equal(summer.searchParams.get("timeMax"), "2026-07-17T04:00:00.000Z");
});

test("calendar keeps today and the next two Indianapolis days", () => {
  const now = new Date("2026-11-14T15:00:00Z");
  const days = groupEvents(
    [
      event("yesterday", "2026-11-13T15:00:00Z"),
      event("today", "2026-11-14T15:00:00Z"),
      event("tomorrow", "2026-11-15T18:00:00Z"),
      event("day-after", "2026-11-17T03:30:00Z"),
      event("too-late", "2026-11-17T15:00:00Z"),
      event("all-day", "2026-11-16", true),
    ],
    now,
  );
  assert.deepEqual(
    days.map((day) => day.date),
    ["2026-11-14", "2026-11-15", "2026-11-16"],
  );
  assert.deepEqual(days[0]?.events.map((item) => item.id), ["today"]);
  assert.equal(days[2]?.events[0]?.id, "all-day");
  assert.equal(days[2]?.events[1]?.id, "day-after");
});

test("an event already underway still shows on the days it covers", () => {
  const now = new Date("2026-11-14T15:00:00Z");
  const days = groupEvents(
    [
      {
        id: "onsite",
        title: "On site",
        start: "2026-11-13",
        end: "2026-11-16",
        allDay: true,
        calendar: "",
      },
    ],
    now,
  );
  assert.deepEqual(
    days.map((day) => day.date),
    ["2026-11-14", "2026-11-15"],
  );
});

test("only events Eric organizes or has not declined stay", () => {
  assert.equal(eventIsMine({ organizer: { self: true } }, ME), true);
  assert.equal(eventIsMine({ organizer: { email: "Fetcho@firstduecom.com" } }, ME), true);
  assert.equal(
    eventIsMine(
      {
        organizer: { email: "alex@firstduecom.com" },
        attendees: [{ email: ME, responseStatus: "accepted" }],
      },
      ME,
    ),
    true,
  );
  assert.equal(
    eventIsMine(
      {
        organizer: { email: "alex@firstduecom.com" },
        attendees: [{ self: true, responseStatus: "needsAction" }],
      },
      ME,
    ),
    true,
  );
  assert.equal(
    eventIsMine(
      {
        organizer: { email: "alex@firstduecom.com" },
        attendees: [{ self: true, responseStatus: "tentative" }],
      },
      ME,
    ),
    true,
  );
  assert.equal(
    eventIsMine(
      {
        organizer: { email: "alex@firstduecom.com" },
        attendees: [{ self: true, responseStatus: "declined" }],
      },
      ME,
    ),
    false,
  );
  assert.equal(eventIsMine({ organizer: { email: "team@firstduecom.com" } }, ME), false);
  assert.equal(
    eventIsMine({ organizer: { self: true }, attendees: [{ self: true, responseStatus: "declined" }] }, ME),
    true,
  );
});

test("Lasso events on Eric's calendar stay even when he is not a guest", () => {
  const lasso = {
    summary: "[Lasso] Load-in · convention center",
    organizer: { email: "sync@lasso.io" },
  };
  assert.equal(includeCalendarEvent(lasso, ME), true);
  assert.equal(includeCalendarEvent(lasso, "fetcho@fdcav.com"), true);
  assert.equal(includeCalendarEvent({ summary: "  [Lasso] Shop day" }, "alex@firstduecom.com"), true);
  assert.equal(
    includeCalendarEvent(
      {
        summary: "[Lasso] Declined hold",
        organizer: { email: "sync@lasso.io" },
        attendees: [{ email: ME, responseStatus: "declined" }],
      },
      ME,
    ),
    true,
  );
  assert.equal(includeCalendarEvent({ summary: "Team standup", organizer: { email: "alex@firstduecom.com" } }, ME), false);
  assert.equal(
    includeCalendarEvent(
      { summary: "Quote review", organizer: { email: "fetcho@firstduecom.com" } },
      "fetcho@fdcav.com",
    ),
    true,
  );
});
