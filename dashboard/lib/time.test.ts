import assert from "node:assert/strict";
import test from "node:test";
import { addDays, chicagoWeekday, civilWeekday, dateKey, diffDays, eventStartLabel, isChicagoWeekend, zonedDateTime } from "./time.ts";

test("Indianapolis date key respects Eastern offset and daylight time", () => {
  assert.equal(dateKey(new Date("2026-11-14T03:30:00Z")), "2026-11-13");
  assert.equal(dateKey(new Date("2026-11-14T05:30:00Z")), "2026-11-14");
  assert.equal(dateKey(new Date("2026-07-14T03:30:00Z")), "2026-07-13");
  assert.equal(dateKey(new Date("2026-07-14T04:30:00Z")), "2026-07-14");
});

test("start of a civil day converts back to the same date key", () => {
  const winter = zonedDateTime("2026-11-14", 0);
  assert.equal(winter.toISOString(), "2026-11-14T05:00:00.000Z");
  assert.equal(dateKey(winter), "2026-11-14");
  const summer = zonedDateTime("2026-07-14", 0);
  assert.equal(summer.toISOString(), "2026-07-14T04:00:00.000Z");
  assert.equal(dateKey(summer), "2026-07-14");
});

test("calendar day math does not drift across months", () => {
  assert.equal(addDays("2026-11-30", 2), "2026-12-02");
  assert.equal(diffDays("2026-11-16", "2026-11-14"), 2);
});

test("Chicago weekend follows Central time, including the UTC date change and daylight saving", () => {
  assert.equal(chicagoWeekday(new Date("2026-12-05T13:00:00Z")), "Sat");
  assert.equal(isChicagoWeekend(new Date("2026-12-05T13:00:00Z")), true);
  assert.equal(chicagoWeekday(new Date("2026-12-06T13:00:00Z")), "Sun");
  assert.equal(isChicagoWeekend(new Date("2026-12-06T13:00:00Z")), true);
  assert.equal(chicagoWeekday(new Date("2026-12-07T13:00:00Z")), "Mon");
  assert.equal(isChicagoWeekend(new Date("2026-12-07T13:00:00Z")), false);
  assert.equal(isChicagoWeekend(new Date("2026-12-04T13:00:00Z")), false);
  assert.equal(chicagoWeekday(new Date("2026-12-06T05:30:00Z")), "Sat");
  assert.equal(isChicagoWeekend(new Date("2026-12-06T05:30:00Z")), true);
  assert.equal(chicagoWeekday(new Date("2026-12-07T05:30:00Z")), "Sun");
  assert.equal(isChicagoWeekend(new Date("2026-12-07T05:30:00Z")), true);
  assert.equal(chicagoWeekday(new Date("2026-12-07T06:30:00Z")), "Mon");
  assert.equal(isChicagoWeekend(new Date("2026-12-07T06:30:00Z")), false);
  assert.equal(isChicagoWeekend(new Date("2026-07-04T13:00:00Z")), true);
  assert.equal(isChicagoWeekend(new Date("2026-07-06T13:00:00Z")), false);
  assert.equal(civilWeekday("2026-12-07"), 1);
  assert.equal(civilWeekday("2026-12-05"), 6);
  assert.equal(civilWeekday("2026-12-06"), 0);
  assert.equal(civilWeekday("2024-01-01"), 1);
});

test("compact event start labels use the clock time or All day", () => {
  assert.equal(eventStartLabel(zonedDateTime("2026-12-26", 8).toISOString(), false), "8:00 AM");
  assert.equal(eventStartLabel(zonedDateTime("2026-12-26", 13, 30).toISOString(), false), "1:30 PM");
  assert.equal(eventStartLabel("2026-12-26", true), "All day");
  assert.equal(eventStartLabel("not-a-date", false), "");
});
