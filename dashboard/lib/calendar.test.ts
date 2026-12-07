import assert from "node:assert/strict";
import test from "node:test";
import { eventIsMine, groupEvents } from "./calendar.ts";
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

test("calendar keeps today and the next two Eastern days", () => {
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
