import assert from "node:assert/strict";
import test from "node:test";
import { groupEvents } from "./calendar.ts";
import type { CalendarEvent, FollowUpItem, TaskItem } from "./types.ts";
import {
  eventIsToday,
  eventIsUpcoming,
  followUpIsStale,
  loadWidgetToday,
  shapeWidgetToday,
  uniqueCalendarEvents,
  widgetAuthStatus,
  widgetEventTimeLabel,
  widgetOwnerEmail,
  widgetTokensEqual,
  WIDGET_URLS,
} from "./widget.ts";

const NOW = new Date("2026-12-27T16:00:00.000Z"); // 11:00 AM in Indianapolis

function event(partial: Partial<CalendarEvent> & Pick<CalendarEvent, "id" | "title" | "start" | "end">): CalendarEvent {
  return {
    allDay: false,
    calendar: "",
    ...partial,
  };
}

test("widget auth is 503 when the token is missing and 401 when the bearer is wrong", () => {
  assert.equal(widgetAuthStatus("Bearer secret", undefined), "unconfigured");
  assert.equal(widgetAuthStatus("Bearer secret", "   "), "unconfigured");
  assert.equal(widgetAuthStatus(null, "widget-secret"), "unauthorized");
  assert.equal(widgetAuthStatus("Bearer nope", "widget-secret"), "unauthorized");
  assert.equal(widgetAuthStatus("Bearer widget-secret-extra", "widget-secret"), "unauthorized");
  assert.equal(widgetAuthStatus("Bearer widget-secret", "widget-secret"), "ok");
  assert.equal(widgetAuthStatus("bearer widget-secret", "widget-secret"), "ok");
});

test("timing-safe compare accepts equal tokens and rejects length mismatches", () => {
  assert.equal(widgetTokensEqual("abc", "abc"), true);
  assert.equal(widgetTokensEqual("abc", "abcd"), false);
  assert.equal(widgetTokensEqual("short", "a-much-longer-widget-token"), false);
});

test("widget owner email prefers Eric's firstduecom.com address", () => {
  const previous = process.env.ALLOWED_EMAILS;
  process.env.ALLOWED_EMAILS = "fetcho@fdcav.com,other@firstduecom.com";
  try {
    assert.equal(widgetOwnerEmail(), "fetcho@firstduecom.com");
  } finally {
    if (previous === undefined) delete process.env.ALLOWED_EMAILS;
    else process.env.ALLOWED_EMAILS = previous;
  }
});

test("next events skip finished meetings, keep all-day today, and stay unique across days", () => {
  const days = groupEvents(
    [
      event({
        id: "past",
        title: "Morning load-in",
        start: "2026-12-27T13:00:00.000Z",
        end: "2026-12-27T15:00:00.000Z",
      }),
      event({
        id: "now",
        title: "Site walk",
        start: "2026-12-27T16:30:00.000Z",
        end: "2026-12-27T17:30:00.000Z",
        location: "Hall A",
      }),
      event({
        id: "all-day",
        title: "On call",
        start: "2026-12-27",
        end: "2026-12-28",
        allDay: true,
      }),
      event({
        id: "span",
        title: "Two-day show",
        start: "2026-12-27",
        end: "2026-12-29",
        allDay: true,
      }),
    ],
    NOW,
  );
  const unique = uniqueCalendarEvents(days);
  assert.equal(unique.filter((item) => item.id === "span").length, 1);
  assert.equal(eventIsUpcoming(unique.find((item) => item.id === "past")!, NOW), false);
  assert.equal(eventIsUpcoming(unique.find((item) => item.id === "all-day")!, NOW), true);

  const payload = shapeWidgetToday({
    now: NOW,
    calendar: { days, count: days.reduce((sum, day) => sum + day.events.length, 0) },
    tasks: [],
    drafts: [],
    followUps: [],
  });
  assert.equal(payload.counts.events, days.reduce((sum, day) => sum + day.events.length, 0));
  assert.deepEqual(
    payload.nextEvents.map((item) => item.title),
    ["On call", "Two-day show", "Site walk"],
  );
  assert.equal(payload.nextEvents[0]?.isAllDay, true);
  assert.equal(payload.nextEvents[0]?.isToday, true);
  assert.equal(payload.nextEvents[1]?.isToday, true);
  assert.equal(payload.nextEvents[2]?.isToday, true);
  assert.match(payload.nextEvents[0]?.timeLabel ?? "", /All day/);
  assert.equal(
    eventIsToday(
      event({
        id: "span-today",
        title: "Overnight",
        start: "2026-12-26T22:00:00.000Z",
        end: "2026-12-27T18:00:00.000Z",
      }),
      NOW,
    ),
    true,
  );
});

test("next events return up to eight upcoming calendar items", () => {
  const events = Array.from({ length: 10 }, (_, index) => {
    const startHour = 17 + Math.floor(index / 2);
    const startMinute = (index % 2) * 30;
    const endHour = startHour + (startMinute === 30 ? 1 : 0);
    const endMinute = startMinute === 30 ? 0 : 30;
    return event({
      id: `ev-${index + 1}`,
      title: `Event ${index + 1}`,
      start: `2026-12-27T${String(startHour).padStart(2, "0")}:${String(startMinute).padStart(2, "0")}:00.000Z`,
      end: `2026-12-27T${String(endHour).padStart(2, "0")}:${String(endMinute).padStart(2, "0")}:00.000Z`,
    });
  });
  const days = groupEvents(events, NOW);
  const payload = shapeWidgetToday({
    now: NOW,
    calendar: { days, count: events.length },
    tasks: [],
    drafts: [],
    followUps: [],
  });
  assert.equal(payload.nextEvents.length, 8);
  assert.deepEqual(
    payload.nextEvents.map((item) => item.title),
    ["Event 1", "Event 2", "Event 3", "Event 4", "Event 5", "Event 6", "Event 7", "Event 8"],
  );
});

test("widget payload uses dashboard order and Indianapolis labels", () => {
  const followUps: FollowUpItem[] = [
    {
      id: "1",
      from: "Alex Rivera",
      email: "alex@example.com",
      subject: "Quote for gala",
      snippet: "",
      dateLabel: "Today, 9:15 AM",
      receivedAt: "2026-12-27T14:15:00.000Z",
      link: "https://mail.google.com/mail/u/0/#all/1",
      iosLink: "googlegmail://conversation/?conversationID=thread-f:1&account=eric%40fdcav.com",
    },
    {
      id: "2",
      from: "Jordan Lee",
      email: "jordan@example.com",
      subject: "Need crew count",
      snippet: "",
      dateLabel: "Yesterday, 4:02 PM",
      receivedAt: "2026-12-25T12:00:00.000Z",
      link: "https://mail.google.com/mail/u/0/#all/2",
    },
    {
      id: "3",
      from: "Sam",
      email: "sam@example.com",
      subject: "Third",
      snippet: "",
      dateLabel: "Today, 8:00 AM",
      link: "https://mail.google.com",
    },
  ];
  const tasks: TaskItem[] = [
    { id: "t1", content: "Call venue", dueLabel: "today", overdue: false, priority: 4 },
    { id: "t2", content: "Send invoice", dueLabel: "yesterday", overdue: true, priority: 1 },
    { id: "t3", content: "Later", overdue: false, priority: 1 },
  ];
  const payload = shapeWidgetToday({
    now: NOW,
    calendar: {
      days: [
        {
          date: "2026-12-28",
          label: "Tomorrow",
          events: [
            event({
              id: "tmr",
              title: "Advance call",
              start: "2026-12-28T15:00:00.000Z",
              end: "2026-12-28T16:00:00.000Z",
            }),
          ],
        },
      ],
      count: 1,
    },
    tasks,
    drafts: [{}, {}],
    followUps,
  });
  assert.equal(payload.dashboardUrl, "https://dash.firstduecom.com");
  assert.deepEqual(payload.urls, WIDGET_URLS);
  assert.equal(payload.urls.calendar, "https://dash.firstduecom.com/#calendar");
  assert.equal(payload.urls.followUps, "https://dash.firstduecom.com/#followups");
  assert.deepEqual(payload.counts, { events: 1, tasks: 3, drafts: 2, followUps: 3, overdueTasks: 1 });
  assert.equal(payload.topFollowUps.length, 2);
  assert.equal(payload.topFollowUps[0]?.fromName, "Alex Rivera");
  assert.equal(
    payload.topFollowUps[0]?.gmailUrl,
    "googlegmail://conversation/?conversationID=thread-f:1&account=eric%40fdcav.com",
  );
  assert.equal(payload.topFollowUps[0]?.isStale, false);
  assert.equal(payload.topFollowUps[1]?.gmailUrl, "https://mail.google.com/mail/u/0/#all/2");
  assert.equal(payload.topFollowUps[1]?.isStale, true);
  assert.equal(payload.topTasks.length, 2);
  assert.equal(payload.topTasks[0]?.dueLabel, "today");
  assert.equal(payload.topTasks[0]?.isOverdue, false);
  assert.equal(payload.topTasks[1]?.dueLabel, "yesterday");
  assert.equal(payload.topTasks[1]?.isOverdue, true);
  assert.match(payload.nextEvents[0]?.timeLabel ?? "", /Tomorrow/);
  assert.equal(payload.nextEvents[0]?.isToday, false);
  assert.equal(
    followUpIsStale(
      {
        id: "fresh",
        from: "Alex",
        email: "alex@example.com",
        subject: "Fresh",
        snippet: "",
        dateLabel: "Today",
        receivedAt: "2026-12-26T16:00:00.000Z",
        link: "https://mail.google.com",
      },
      NOW,
    ),
    false,
  );
  assert.match(widgetEventTimeLabel(event({
    id: "clock",
    title: "Clock",
    start: "2026-12-27T18:00:00.000Z",
    end: "2026-12-27T19:00:00.000Z",
  }), NOW), /1:00 PM/);
});

test("one failed source still returns the others", async () => {
  const previous = process.env.DEMO_MODE;
  process.env.DEMO_MODE = "false";
  try {
    const payload = await loadWidgetToday(
      {
        loadCalendar: async () => {
          throw new Error("calendar down");
        },
        loadTasks: async () => [{ id: "t1", content: "Pack cases", overdue: false, priority: 1 }],
        loadDrafts: async () => [{}, {}, {}],
        loadFollowUps: async () => {
          throw new Error("gmail down");
        },
      },
      NOW,
    );
    assert.equal(payload.counts.events, 0);
    assert.equal(payload.counts.tasks, 1);
    assert.equal(payload.counts.drafts, 3);
    assert.equal(payload.counts.followUps, 0);
    assert.equal(payload.counts.overdueTasks, 0);
    assert.equal(payload.topTasks[0]?.title, "Pack cases");
    assert.equal(payload.topTasks[0]?.isOverdue, false);
    assert.deepEqual(payload.nextEvents, []);
    assert.deepEqual(payload.topFollowUps, []);
  } finally {
    if (previous === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previous;
  }
});

test("widget route rejects missing config and bad tokens, and never writes", async () => {
  const previous = process.env.WIDGET_API_TOKEN;
  const { GET } = await import("../app/api/widget/today/route.ts");
  try {
    delete process.env.WIDGET_API_TOKEN;
    const missing = await GET(new Request("http://localhost/api/widget/today"));
    assert.equal(missing.status, 503);
    assert.equal(missing.headers.get("Cache-Control"), "private, no-store");

    process.env.WIDGET_API_TOKEN = "widget-test-secret";
    const denied = await GET(new Request("http://localhost/api/widget/today"));
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get("Cache-Control"), "private, no-store");

    const wrong = await GET(
      new Request("http://localhost/api/widget/today", {
        headers: { authorization: "Bearer other-secret" },
      }),
    );
    assert.equal(wrong.status, 401);
  } finally {
    if (previous === undefined) delete process.env.WIDGET_API_TOKEN;
    else process.env.WIDGET_API_TOKEN = previous;
  }
});
