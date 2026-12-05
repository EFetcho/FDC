import assert from "node:assert/strict";
import test from "node:test";
import { formatBirthdayDate } from "./birthday.ts";
import { reminderPayload, type ReminderPayload, type SlackBlock } from "./slack.ts";
import type { CrmDb, Deal } from "./types.ts";

const today = "2026-12-05";

function deal(partial: Partial<Deal> = {}): Deal {
  return {
    id: "deal-1",
    eventName: "Embassy Gala",
    companyId: "co",
    contactId: "ct",
    ownerEmail: "fetcho@fdcav.com",
    stage: "Quote Sent",
    eventStart: "2026-12-20",
    venue: "Embassy Theatre",
    guestCount: 100,
    value: 25000,
    repeatClient: false,
    lassoUrl: "",
    source: "Referral",
    followUpDate: "2026-12-01",
    followUpAssigneeEmail: "fetcho@fdcav.com",
    createdAt: "2026-12-01T15:00:00.000Z",
    updatedAt: "2026-12-01T15:00:00.000Z",
    lastActivityAt: "2026-12-01T15:00:00.000Z",
    activities: [],
    ...partial,
  };
}

function db(contacts: CrmDb["contacts"], deals: Deal[] = []): CrmDb {
  return {
    version: 1,
    companies: [{ id: "co", name: "Embassy Theatre", city: "Fort Wayne, IN" }],
    contacts,
    deals,
    team: [{ email: "fetcho@fdcav.com", name: "Eric Fetcho", role: "ADMIN", slackUserId: "U01ERICFDC" }],
    audit: [],
    presence: [],
  };
}

function blockText(payload: ReminderPayload): string {
  return payload.blocks.map((block) => textOf(block)).join("\n");
}

function textOf(block: SlackBlock): string {
  if (block.type === "header") return block.text.text;
  if (block.type === "section") return block.text.text;
  if (block.type === "context") return block.elements.map((item) => item.text).join("\n");
  return "";
}

test("birthday sections are omitted when nobody has a birthday, and follow-up mentions stay", () => {
  const payload = reminderPayload(
    db([{ id: "ct", companyId: "co", name: "Lena Ortiz", email: "lena@example.com" }], [deal()]),
    today,
    { now: new Date("2026-12-05T16:00:00.000Z") },
  );
  const text = blockText(payload);
  assert.equal(payload.empty, false);
  assert.equal(payload.birthdaysToday, 0);
  assert.equal(payload.birthdaysThisWeek, 0);
  assert.equal(text.includes("Birthday"), false);
  assert.equal(text.includes("<@U01ERICFDC>"), true);
  assert.match(payload.text, /^FDC sales follow-ups: 1 overdue, 0 due today, 0 stale quotes$/);
});

test("birthdays today and this week list the contact and company without mentioning anyone", () => {
  const payload = reminderPayload(
    db(
      [
        { id: "today", companyId: "co", name: "<@U0HACKER>", email: "a@example.com", birthday: { month: 12, day: 5 } },
        { id: "week", companyId: "co", name: "Marcus Hale", email: "m@example.com", birthday: { month: 12, day: 8, year: 1978 } },
        { id: "later", companyId: "co", name: "June Adler", email: "j@example.com", birthday: { month: 12, day: 20 } },
      ],
      [deal()],
    ),
    today,
    { now: new Date("2026-12-05T16:00:00.000Z") },
  );
  const text = blockText(payload);
  assert.equal(payload.birthdaysToday, 1);
  assert.equal(payload.birthdaysThisWeek, 1);
  assert.equal(payload.empty, false);
  assert.ok(text.indexOf("*Birthdays today*") < text.indexOf("*Birthdays this week*"));
  assert.match(text, /\*Birthdays today\*\n&lt;@U0HACKER&gt; · Embassy Theatre/);
  assert.match(text, new RegExp(`Marcus Hale · Embassy Theatre · ${formatBirthdayDate("2026-12-08")}`));
  assert.equal(text.includes("June Adler"), false);
  assert.equal(text.includes("<@U0HACKER>"), false);
  assert.equal(text.includes("1978"), false);
  assert.equal((text.match(/<@/g) ?? []).length, 1);
  assert.equal(text.includes("<@U01ERICFDC>"), true);
  assert.match(payload.text, /1 birthday today, 1 birthday this week$/);
});

test("a quiet follow-up day still posts when someone has a birthday", () => {
  const onlyToday = reminderPayload(
    db([{ id: "today", companyId: "co", name: "Lena Ortiz", email: "lena@example.com", birthday: { month: 12, day: 5 } }]),
    today,
  );
  assert.equal(onlyToday.empty, false);
  assert.match(blockText(onlyToday), /Nothing is overdue/);
  assert.match(blockText(onlyToday), /\*Birthdays today\*\nLena Ortiz · Embassy Theatre/);
  assert.equal(blockText(onlyToday).includes("Birthdays this week"), false);
  assert.equal(blockText(onlyToday).includes("<@"), false);

  const onlyWeek = reminderPayload(
    db([{ id: "week", companyId: "co", name: "Marcus Hale", email: "m@example.com", birthday: { month: 12, day: 9 } }]),
    today,
  );
  assert.equal(onlyWeek.birthdaysToday, 0);
  assert.equal(onlyWeek.birthdaysThisWeek, 1);
  assert.equal(blockText(onlyWeek).includes("Birthdays today"), false);
  assert.match(blockText(onlyWeek), /\*Birthdays this week\*\nMarcus Hale · Embassy Theatre/);

  const quiet = reminderPayload(
    db([{ id: "ct", companyId: "co", name: "Lena Ortiz", email: "lena@example.com" }]),
    today,
  );
  assert.equal(quiet.empty, true);
  assert.equal(blockText(quiet).includes("Birthday"), false);
});
