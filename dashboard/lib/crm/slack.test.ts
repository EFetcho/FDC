import assert from "node:assert/strict";
import test from "node:test";
import { formatBirthdayDate } from "./birthday.ts";
import { instantPayload, reminderPayload, skipWeekendReminder, type ReminderPayload, type SlackBlock, type SlackPayload } from "./slack.ts";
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

function sectionText(payload: SlackPayload): string {
  const block = payload.blocks[0];
  if (!block || block.type !== "section") return "";
  return block.text.text;
}

test("a Won Slack post stays the same unless wonVia is lasso or email", () => {
  const database = db([]);
  const won = deal({ stage: "Won", value: 12000, venue: "Grand Wayne" });
  const origin = "https://dash.firstduecom.com";
  const plain = instantPayload("won", database, won, origin);
  const plainBody =
    "Won · *Embassy Gala*\n<@U01ERICFDC> · $12,000 · Grand Wayne\n<https://dash.firstduecom.com/crm/deals/deal-1|Open deal>";
  assert.equal(plain.text, "Won: Embassy Gala ($12,000)");
  assert.equal(sectionText(plain), plainBody);
  assert.equal(plain.text.includes("approval"), false);
  assert.equal(sectionText(plain).includes("approval"), false);

  const lasso = instantPayload("won", database, { ...won, wonVia: "lasso" }, origin);
  assert.equal(lasso.text, "Won: Embassy Gala ($12,000) (via Lasso approval)");
  assert.equal(sectionText(lasso), `${plainBody}\n(via Lasso approval)`);
  assert.ok(lasso.text.endsWith("(via Lasso approval)"));
  assert.ok(sectionText(lasso).endsWith("(via Lasso approval)"));

  const email = instantPayload("won", database, { ...won, wonVia: "email" }, origin);
  assert.equal(email.text, "Won: Embassy Gala ($12,000) (via email approval)");
  assert.ok(sectionText(email).endsWith("(via email approval)"));

  const messy = instantPayload("won", database, { ...won, wonVia: "  LASSO " as Deal["wonVia"] }, origin);
  assert.ok(messy.text.endsWith("(via Lasso approval)"));
  assert.ok(sectionText(messy).endsWith("(via Lasso approval)"));

  const ignored = instantPayload("won", database, { ...won, wonVia: "phone" as Deal["wonVia"] }, origin);
  assert.equal(ignored.text, plain.text);
  assert.equal(sectionText(ignored), plainBody);

  const otherField = { ...won, wonSource: "lasso" } as Deal;
  const untagged = instantPayload("won", database, otherField, origin);
  assert.equal(untagged.text, plain.text);
  assert.equal(sectionText(untagged), plainBody);

  const lead = instantPayload("new", database, { ...won, stage: "New Lead", wonVia: "lasso" }, origin);
  assert.equal(lead.text, "New lead: Embassy Gala ($12,000)");
  assert.equal(lead.text.includes("approval"), false);
});

test("mark-won route requires the cron bearer and a deal id", async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "cron-test-secret";
  try {
    const { POST } = await import("../../app/api/cron/mark-won/route.ts");
    const denied = await POST(
      new Request("http://localhost/api/cron/mark-won", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dealId: "deal-sweetwater", wonVia: "lasso" }),
      }),
    );
    assert.equal(denied.status, 401);

    const missing = await POST(
      new Request("http://localhost/api/cron/mark-won", {
        method: "POST",
        headers: { authorization: "Bearer cron-test-secret", "content-type": "application/json" },
        body: JSON.stringify({ wonVia: "lasso" }),
      }),
    );
    assert.equal(missing.status, 400);
    const body = (await missing.json()) as { error?: string };
    assert.match(body.error ?? "", /dealId/);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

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

test("Monday lists Saturday and Sunday follow-ups and birthdays as this weekend", () => {
  const monday = "2026-12-07";
  const payload = reminderPayload(
    db(
      [
        { id: "sat", companyId: "co", name: "Sat Person", email: "s@example.com", birthday: { month: 12, day: 5 } },
        { id: "sun", companyId: "co", name: "Sun Person", email: "u@example.com", birthday: { month: 12, day: 6 } },
        { id: "fri", companyId: "co", name: "Fri Person", email: "f@example.com", birthday: { month: 12, day: 4 } },
        { id: "mon", companyId: "co", name: "Mon Person", email: "m@example.com", birthday: { month: 12, day: 7 } },
        { id: "wed", companyId: "co", name: "Wed Person", email: "w@example.com", birthday: { month: 12, day: 9 } },
      ],
      [
        deal({ id: "due-sat", eventName: "Saturday Show", followUpDate: "2026-12-05", value: 3000, stage: "Contacted" }),
        deal({ id: "due-sun", eventName: "Sunday Show", followUpDate: "2026-12-06", value: 2000, stage: "Contacted" }),
        deal({ id: "due-fri", eventName: "Friday Show", followUpDate: "2026-12-04", value: 1000, stage: "Contacted" }),
        deal({ id: "due-mon", eventName: "Monday Show", followUpDate: monday, value: 500, stage: "Contacted" }),
        deal({ id: "lost", eventName: "Lost Show", followUpDate: "2026-12-05", value: 90000, stage: "Lost" }),
      ],
    ),
    monday,
    { now: new Date("2026-12-07T13:00:00.000Z") },
  );
  const text = blockText(payload);
  assert.equal(payload.dueThisWeekend, 2);
  assert.equal(payload.overdue, 1);
  assert.equal(payload.dueToday, 1);
  assert.equal(payload.stale, 0);
  assert.equal(payload.birthdaysThisWeekend, 2);
  assert.equal(payload.birthdaysToday, 1);
  assert.equal(payload.birthdaysThisWeek, 1);
  assert.equal(payload.empty, false);
  assert.equal(text.includes("Lost Show"), false);
  assert.equal(text.includes("Fri Person"), false);
  assert.ok(text.indexOf("*Due this weekend*") < text.indexOf("*Overdue*"));
  assert.ok(text.indexOf("*Overdue*") < text.indexOf("*Due today*"));
  assert.ok(text.indexOf("*Birthdays this weekend*") < text.indexOf("*Birthdays today*"));
  assert.ok(text.indexOf("*Birthdays today*") < text.indexOf("*Birthdays this week*"));
  assert.match(text, /\*Due this weekend\* · 2/);
  assert.match(text, /Saturday Show[\s\S]*follow-up was this weekend · Saturday, Dec 5/);
  assert.match(text, /Sunday Show[\s\S]*follow-up was this weekend · Sunday, Dec 6/);
  const friday = text.split("Friday Show")[1]?.split("Monday Show")[0] ?? "";
  assert.match(friday, /follow-up was/);
  assert.equal(friday.includes("this weekend"), false);
  assert.match(text, /Sat Person · Embassy Theatre · Sat, Dec 5/);
  assert.match(text, /Sun Person · Embassy Theatre · Sun, Dec 6/);
  assert.match(text, /\*Birthdays today\*\nMon Person · Embassy Theatre/);
  assert.match(text, /Wed Person · Embassy Theatre/);
  assert.match(payload.text, /^FDC sales follow-ups: 2 follow-ups due this weekend, 1 overdue, 1 due today, 0 stale quotes, 2 birthdays this weekend, 1 birthday today, 1 birthday this week$/);
});

test("a single weekend follow-up stays singular, and Tuesday does not repeat the weekend", () => {
  const one = reminderPayload(
    db([], [deal({ eventName: "Sunday Only", followUpDate: "2026-12-06", stage: "Contacted" })]),
    "2026-12-07",
  );
  assert.equal(one.dueThisWeekend, 1);
  assert.equal(one.overdue, 0);
  assert.match(one.text, /1 follow-up due this weekend, 0 overdue, 0 due today, 0 stale quotes$/);

  const tuesday = reminderPayload(
    db(
      [{ id: "sat", companyId: "co", name: "Sat Person", email: "s@example.com", birthday: { month: 12, day: 5 } }],
      [
        deal({ id: "due-sat", eventName: "Saturday Show", followUpDate: "2026-12-05", stage: "Contacted" }),
        deal({ id: "due-sun", eventName: "Sunday Show", followUpDate: "2026-12-06", stage: "Contacted" }),
      ],
    ),
    "2026-12-08",
  );
  assert.equal(tuesday.dueThisWeekend, 0);
  assert.equal(tuesday.birthdaysThisWeekend, 0);
  assert.equal(tuesday.overdue, 2);
  assert.equal(tuesday.birthdaysToday, 0);
  const text = blockText(tuesday);
  assert.equal(text.includes("this weekend"), false);
  assert.equal(text.includes("Sat Person"), false);
  assert.match(text, /Saturday Show/);
  assert.match(text, /Sunday Show/);
});

test("Monday after New Year still catches the previous Saturday and Sunday", () => {
  const payload = reminderPayload(
    db(
      [
        { id: "fri", companyId: "co", name: "Fri Person", email: "f@example.com", birthday: { month: 12, day: 29 } },
        { id: "sat", companyId: "co", name: "Sat Person", email: "s@example.com", birthday: { month: 12, day: 30 } },
        { id: "sun", companyId: "co", name: "Sun Person", email: "u@example.com", birthday: { month: 12, day: 31 } },
        { id: "mon", companyId: "co", name: "Mon Person", email: "m@example.com", birthday: { month: 1, day: 1 } },
      ],
      [
        deal({ id: "due-fri", eventName: "Friday Show", followUpDate: "2023-12-29", stage: "Contacted", value: 1000 }),
        deal({ id: "due-sat", eventName: "Saturday Show", followUpDate: "2023-12-30", stage: "Contacted", value: 3000 }),
        deal({ id: "due-sun", eventName: "Sunday Show", followUpDate: "2023-12-31", stage: "Contacted", value: 2000 }),
      ],
    ),
    "2024-01-01",
  );
  assert.equal(payload.dueThisWeekend, 2);
  assert.equal(payload.overdue, 1);
  assert.equal(payload.birthdaysThisWeekend, 2);
  assert.equal(payload.birthdaysToday, 1);
  const text = blockText(payload);
  assert.match(text, /this weekend · Saturday, Dec 30/);
  assert.match(text, /this weekend · Sunday, Dec 31/);
  assert.match(text, /Sat Person · Embassy Theatre · Sat, Dec 30/);
  assert.match(text, /Sun Person · Embassy Theatre · Sun, Dec 31/);
  assert.equal(text.includes("Fri Person"), false);
  const friday = text.split("Friday Show")[1]?.split("Birthdays")[0] ?? "";
  assert.match(friday, /follow-up was Friday, Dec 29/);
  assert.equal(friday.includes("this weekend"), false);
});

test("a weekend birthday still posts on Monday when nothing else is due", () => {
  const payload = reminderPayload(
    db([{ id: "sat", companyId: "co", name: "Sat Person", email: "s@example.com", birthday: { month: 12, day: 5 } }]),
    "2026-12-07",
  );
  assert.equal(payload.empty, false);
  assert.equal(payload.dueThisWeekend, 0);
  assert.equal(payload.birthdaysThisWeekend, 1);
  assert.match(blockText(payload), /Nothing is overdue/);
  assert.match(blockText(payload), /\*Birthdays this weekend\*\nSat Person · Embassy Theatre/);
  assert.match(payload.text, /1 birthday this weekend$/);
});

test("the cron skips Saturday and Sunday in Chicago unless force=1", () => {
  const url = "https://dash.firstduecom.com/api/cron/slack-reminders";
  const saturday = skipWeekendReminder(url, new Date("2026-12-05T13:00:00Z"));
  assert.equal(saturday.skip, true);
  if (saturday.skip) assert.match(saturday.reason, /Monday through Friday/);
  assert.equal(skipWeekendReminder(url, new Date("2026-12-06T13:00:00Z")).skip, true);
  assert.equal(skipWeekendReminder(url, new Date("2026-12-07T05:30:00Z")).skip, true);
  assert.equal(skipWeekendReminder(url, new Date("2026-12-07T13:00:00Z")).skip, false);
  assert.equal(skipWeekendReminder(url, new Date("2026-12-04T13:00:00Z")).skip, false);
  assert.equal(skipWeekendReminder(`${url}?force=1`, new Date("2026-12-05T13:00:00Z")).skip, false);
  assert.equal(skipWeekendReminder(`${url}?force=true`, new Date("2026-12-05T13:00:00Z")).skip, true);
  assert.equal(skipWeekendReminder(`${url}?other=1`, new Date("2026-12-06T13:00:00Z")).skip, true);
});
