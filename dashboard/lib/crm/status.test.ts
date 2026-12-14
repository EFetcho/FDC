import assert from "node:assert/strict";
import test from "node:test";
import { adminEmails, allowedDomains, crmEmailAllowed, resolveRole } from "./access.ts";
import { buildSeed } from "./seed.ts";
import { bearerMatches, reminderPayload } from "./slack.ts";
import { addMonths, followUpStatus, isStaleQuote, pipelineKpis, presetDate, rebookDate } from "./status.ts";
import { applyDealPatch, createDeal } from "./mutate.ts";
import type { Deal } from "./types.ts";
import { FOLLOW_UP_STATUSES, STAGES } from "./types.ts";

const today = "2026-11-30";

function deal(partial: Partial<Deal> & Pick<Deal, "stage">): Deal {
  return {
    id: "d",
    eventName: "Sample",
    companyId: "c",
    contactId: "p",
    ownerEmail: "fetcho@fdcav.com",
    eventStart: today,
    venue: "Hall",
    guestCount: 10,
    value: 1000,
    repeatClient: false,
    lassoUrl: "",
    source: "Referral",
    createdAt: "2026-11-01T15:00:00.000Z",
    updatedAt: "2026-11-01T15:00:00.000Z",
    lastActivityAt: "2026-11-28T15:00:00.000Z",
    activities: [],
    ...partial,
  };
}

test("follow-up badge uses the reminder date, then falls back to inactive", () => {
  assert.equal(followUpStatus(deal({ stage: "Contacted", followUpDate: "2026-11-29" }), today), "Overdue");
  assert.equal(followUpStatus(deal({ stage: "Nurture", followUpDate: "2026-11-29" }), today), "Overdue");
  assert.equal(followUpStatus(deal({ stage: "Won", followUpDate: "2026-11-29" }), today), "Overdue");
  assert.equal(followUpStatus(deal({ stage: "Lost", followUpDate: "2026-11-29" }), today), "Inactive");
  assert.equal(followUpStatus(deal({ stage: "Discovery / Site Visit", followUpDate: today }), today), "Due Today");
  assert.equal(followUpStatus(deal({ stage: "Quote Sent", followUpDate: "2026-12-30" }), today), "On Track");
  assert.equal(followUpStatus(deal({ stage: "Quote Sent", followUpDate: "2026-12-31" }), today), "Snoozed / Future");
  assert.equal(followUpStatus(deal({ stage: "New Lead" }), today), "Inactive");
  assert.equal(followUpStatus(deal({ stage: "Negotiating", followUpDate: "2027-05-30" }), today), "Snoozed / Future");
});

test("quote and negotiating deals go stale after 5 quiet days", () => {
  const quiet = "2026-11-25T15:00:00.000Z";
  const fresh = "2026-11-26T15:00:00.000Z";
  assert.equal(isStaleQuote(deal({ stage: "Quote Sent", lastActivityAt: quiet }), today), true);
  assert.equal(isStaleQuote(deal({ stage: "Negotiating", lastActivityAt: quiet }), today), true);
  assert.equal(isStaleQuote(deal({ stage: "Quote Sent", lastActivityAt: fresh }), today), false);
  assert.equal(isStaleQuote(deal({ stage: "Discovery / Site Visit", lastActivityAt: quiet }), today), false);
});

test("weighted forecast uses stage odds and skips won and lost", () => {
  const deals = [
    deal({ stage: "Discovery / Site Visit", value: 1000, followUpDate: today }),
    deal({ stage: "Quote Sent", value: 1000, followUpDate: "2026-12-06" }),
    deal({ stage: "Negotiating", value: 1000, followUpDate: "2026-12-04" }),
    deal({ stage: "Won", value: 500, wonAt: "2026-02-02" }),
    deal({ stage: "Lost", value: 800 }),
  ];
  const kpis = pipelineKpis(deals, today);
  assert.equal(kpis.openPipeline, 3000);
  assert.equal(kpis.weighted, Math.round(1000 * 0.2 + 1000 * 0.5 + 1000 * 0.8));
  assert.equal(kpis.wonYtd, 500);
  assert.equal(kpis.dueToday, 1);
});

test("presets and annual rebooking land on the right day", () => {
  assert.equal(presetDate(today, "tomorrow"), "2026-12-01");
  assert.equal(presetDate(today, "3d"), "2026-12-03");
  assert.equal(presetDate(today, "1w"), "2026-12-07");
  assert.equal(presetDate(today, "1m"), "2026-12-30");
  assert.equal(presetDate(today, "1y"), "2027-11-30");
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(rebookDate(today, 9), "2027-08-30");
  assert.equal(rebookDate(today, 10), "2027-09-30");
});

test("sample pipeline covers every status and stage", () => {
  const db = buildSeed(today);
  const statuses = new Set(db.deals.map((item) => followUpStatus(item, today)));
  for (const status of FOLLOW_UP_STATUSES) assert.equal(statuses.has(status), true, status);
  const stages = new Set(db.deals.map((item) => item.stage));
  for (const stage of STAGES) assert.equal(stages.has(stage), true, stage);
  const kpis = pipelineKpis(db.deals, today);
  assert.equal(kpis.overdue >= 1, true);
  assert.equal(kpis.dueToday >= 1, true);
  assert.equal(kpis.wonYtd, 28400 + 9600 + 22000 + 18500 + 31000);
  assert.equal(kpis.weighted < kpis.openPipeline, true);
  assert.equal(db.deals.some((item) => isStaleQuote(item, today)), true);
  assert.equal(db.companies.length >= 8, true);
  assert.equal(db.contacts.length >= 8, true);
});

function restoreEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

test("google access is the firstduecom.com workspace", () => {
  const previousDomains = process.env.ALLOWED_DOMAINS;
  const previousEmails = process.env.ALLOWED_EMAILS;
  process.env.ALLOWED_DOMAINS = "fdcav.com, firstduecom.com";
  process.env.ALLOWED_EMAILS = "guest@example.com,fetcho@fdcav.com";
  assert.deepEqual(allowedDomains(), ["firstduecom.com"]);
  assert.equal(crmEmailAllowed("Fetcho@Fdcav.com"), false);
  assert.equal(crmEmailAllowed("rep@firstduecom.com"), true);
  assert.equal(crmEmailAllowed("guest@example.com"), false);
  assert.equal(crmEmailAllowed("other@gmail.com"), false);
  process.env.ALLOWED_EMAILS = "";
  assert.equal(crmEmailAllowed("guest@example.com"), false);
  assert.equal(crmEmailAllowed("rep@fdcav.com"), false);
  delete process.env.ALLOWED_DOMAINS;
  assert.deepEqual(allowedDomains(), ["firstduecom.com"]);
  restoreEnv("ALLOWED_DOMAINS", previousDomains);
  restoreEnv("ALLOWED_EMAILS", previousEmails);
});

test("stored team role wins over the admin env list", () => {
  const previous = process.env.CRM_ADMIN_EMAILS;
  process.env.CRM_ADMIN_EMAILS = "fetcho@fdcav.com";
  assert.deepEqual(adminEmails(), ["fetcho@firstduecom.com"]);
  assert.equal(resolveRole("jordan.hale@fdcav.com", []), "SALES");
  assert.equal(resolveRole("fetcho@firstduecom.com", []), "ADMIN");
  assert.equal(resolveRole("fetcho@fdcav.com", []), "SALES");
  assert.equal(
    resolveRole("fetcho@firstduecom.com", [{ email: "fetcho@firstduecom.com", name: "Eric", role: "SALES", slackUserId: "" }]),
    "SALES",
  );
  restoreEnv("CRM_ADMIN_EMAILS", previous);
});

test("lost deals require a reason and won deals can rebook", () => {
  const db = buildSeed(today);
  const actor = { email: "fetcho@fdcav.com", name: "Eric Fetcho" };
  assert.throws(() => applyDealPatch(db, "deal-embassy-gala", { stage: "Lost" }, actor, new Date("2026-11-30T16:00:00Z")), /lost reason/);
  const lost = applyDealPatch(
    db,
    "deal-embassy-gala",
    { stage: "Lost", lostReason: "Ghosted" },
    actor,
    new Date("2026-11-30T16:00:00Z"),
  );
  assert.equal(lost.stage, "Lost");
  assert.equal(lost.lostReason, "Ghosted");
  const won = applyDealPatch(db, "deal-parkview-summit", { stage: "Won" }, actor, new Date("2026-11-30T16:00:00Z"));
  assert.equal(won.wonAt, today);
  const rebooked = applyDealPatch(db, "deal-parkview-summit", { rebookMonths: 9 }, actor, new Date("2026-11-30T16:00:00Z"));
  assert.equal(rebooked.followUpDate, "2027-08-30");
  assert.match(rebooked.activities.at(-1)?.text ?? "", /9-month/);
});

test("new lead creates a company and contact when they are new", () => {
  const db = buildSeed(today);
  const { deal: created, company, contact } = createDeal(
    db,
    {
      eventName: "Clyde Lobby Launch",
      companyName: "New Venue Co",
      contactName: "Riley Quinn",
      contactEmail: "riley@newvenue.example",
      eventStart: "2027-01-12",
      value: 5400,
      source: "Cold Outreach",
      ownerEmail: "jordan.hale@fdcav.com",
    },
    { email: "jordan.hale@fdcav.com", name: "Jordan Hale" },
    new Date("2026-11-30T16:00:00Z"),
  );
  assert.equal(created.stage, "New Lead");
  assert.equal(company.name, "New Venue Co");
  assert.equal(contact.email, "riley@newvenue.example");
  assert.equal(followUpStatus(created, today), "Inactive");
});

test("slack reminder names overdue, due today, and stale quotes", () => {
  const db = buildSeed(today);
  const payload = reminderPayload(db, today, { origin: "https://dash.firstduecom.com", test: true, now: new Date("2026-11-30T16:00:00.000Z") });
  assert.match(payload.text, /overdue/);
  const blob = JSON.stringify(payload.blocks);
  assert.match(blob, /Overdue/);
  assert.match(blob, /Due today/);
  assert.match(blob, /Stale quotes/);
  assert.match(blob, /<@U01JORDANH>/);
  assert.match(blob, /https:\/\/dash\.firstduecom\.com\/crm\/deals\/deal-embassy-gala/);
  assert.equal(blob.includes("xoxb-"), false);
  assert.equal(bearerMatches("Bearer secret-value", "secret-value"), true);
  assert.equal(bearerMatches("Bearer secret-value", "other-value"), false);
  assert.equal(bearerMatches("Bearer secret-value", ""), false);
  assert.equal(payload.empty, false);
});
