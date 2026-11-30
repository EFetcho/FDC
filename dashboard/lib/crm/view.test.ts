import assert from "node:assert/strict";
import test from "node:test";
import { buildSeed } from "./seed.ts";
import { compareBlankLast, compareNumber, nextSort } from "./sort.ts";
import type { CrmDb, Deal, TeamMember } from "./types.ts";
import { companySalesManager, companySummary, presentDeal, sortDeals } from "./view.ts";

const today = "2026-11-30";

const team: TeamMember[] = [
  { email: "ada@fdcav.com", name: "Ada Owner", role: "SALES", slackUserId: "" },
  { email: "bea@fdcav.com", name: "Bea Owner", role: "SALES", slackUserId: "" },
];

function deal(partial: Partial<Deal> & Pick<Deal, "id" | "ownerEmail" | "stage" | "value">): Deal {
  return {
    eventName: partial.id,
    companyId: "c",
    contactId: "p",
    eventStart: today,
    venue: "Hall",
    guestCount: 10,
    repeatClient: false,
    lassoUrl: "",
    source: "Referral",
    createdAt: "2026-11-01T15:00:00.000Z",
    updatedAt: "2026-11-01T15:00:00.000Z",
    lastActivityAt: "2026-11-01T15:00:00.000Z",
    activities: [],
    ...partial,
  };
}

function db(deals: Deal[]): CrmDb {
  return {
    version: 1,
    companies: [{ id: "c", name: "Sample Co", city: "Town" }],
    contacts: [],
    deals,
    team,
    audit: [],
    presence: [],
  };
}

test("sales manager comes from the open deal with the most value", () => {
  const empty = companySalesManager(db([]), "c");
  assert.deepEqual(empty, { email: "", name: "Unassigned", also: [] });

  const openBeatsClosed = companySalesManager(db([
    deal({ id: "open", ownerEmail: "bea@fdcav.com", stage: "Quote Sent", value: 100, updatedAt: "2026-11-02T15:00:00.000Z" }),
    deal({ id: "won", ownerEmail: "ada@fdcav.com", stage: "Won", value: 9000, updatedAt: "2026-11-20T15:00:00.000Z" }),
  ]), "c");
  assert.equal(openBeatsClosed.name, "Bea Owner");
  assert.deepEqual(openBeatsClosed.also, []);

  const byValue = companySalesManager(db([
    deal({ id: "small", ownerEmail: "bea@fdcav.com", stage: "Contacted", value: 100, updatedAt: "2026-11-20T15:00:00.000Z" }),
    deal({ id: "large", ownerEmail: "ada@fdcav.com", stage: "Negotiating", value: 500, updatedAt: "2026-11-02T15:00:00.000Z" }),
  ]), "c");
  assert.equal(byValue.email, "ada@fdcav.com");
  assert.deepEqual(byValue.also, [{ email: "bea@fdcav.com", name: "Bea Owner" }]);

  const byRecency = companySalesManager(db([
    deal({ id: "old", ownerEmail: "ada@fdcav.com", stage: "New Lead", value: 100, updatedAt: "2026-11-02T15:00:00.000Z" }),
    deal({ id: "new", ownerEmail: "bea@fdcav.com", stage: "Contacted", value: 100, updatedAt: "2026-11-20T15:00:00.000Z" }),
  ]), "c");
  assert.equal(byRecency.name, "Bea Owner");

  const byName = companySalesManager(db([
    deal({ id: "bea", ownerEmail: "bea@fdcav.com", stage: "New Lead", value: 100 }),
    deal({ id: "ada", ownerEmail: "ada@fdcav.com", stage: "Contacted", value: 100 }),
  ]), "c");
  assert.equal(byName.name, "Ada Owner");

  const unknown = companySalesManager(db([
    deal({ id: "solo", ownerEmail: "guest@fdcav.com", stage: "New Lead", value: 10 }),
  ]), "missing");
  assert.equal(unknown.name, "Unassigned");

  const emailFallback = companySalesManager(db([
    deal({ id: "solo", ownerEmail: "guest@fdcav.com", stage: "New Lead", value: 10 }),
  ]), "c");
  assert.equal(emailFallback.name, "guest@fdcav.com");
});

test("sample companies use the owner of the open deal", () => {
  const seeded = buildSeed(today);
  assert.equal(companySalesManager(seeded, "co-embassy").name, "Eric Fetcho");
  assert.deepEqual(companySalesManager(seeded, "co-embassy").also, []);
  assert.equal(companySalesManager(seeded, "co-komets").name, "Priya Shah");
  assert.equal(companySalesManager(seeded, "co-parkview").name, "Jordan Hale");
  const company = seeded.companies.find((item) => item.id === "co-embassy");
  assert.ok(company);
  assert.equal(companySummary(seeded, company, today).salesManager.name, "Eric Fetcho");
});

test("sort helpers toggle direction and keep blanks last", () => {
  assert.deepEqual(nextSort(null, "name"), { key: "name", dir: "asc" });
  assert.deepEqual(nextSort(null, "value", "desc"), { key: "value", dir: "desc" });
  assert.deepEqual(nextSort({ key: "name", dir: "asc" }, "name"), { key: "name", dir: "desc" });
  assert.deepEqual(nextSort({ key: "name", dir: "desc" }, "value", "desc"), { key: "value", dir: "desc" });
  assert.equal(compareNumber(2, 10, "asc"), -1);
  assert.equal(compareNumber(2, 10, "desc"), 1);
  assert.ok(compareBlankLast("", "2026-12-01", "asc") > 0);
  assert.ok(compareBlankLast("", "2026-12-01", "desc") > 0);
  assert.ok(compareBlankLast("2026-12-02", "2026-12-01", "desc") < 0);
});

test("deal table sort covers every column and stays stable", () => {
  const database = db([
    deal({ id: "late", eventName: "Bravo", ownerEmail: "bea@fdcav.com", stage: "Quote Sent", value: 100, source: "Website", followUpDate: "2026-12-20", updatedAt: "2026-11-02T15:00:00.000Z" }),
    deal({ id: "soon", eventName: "Alpha", ownerEmail: "ada@fdcav.com", stage: "New Lead", value: 500, source: "Referral", followUpDate: "2026-11-29", updatedAt: "2026-11-03T15:00:00.000Z" }),
    deal({ id: "none", eventName: "Alpha", ownerEmail: "ada@fdcav.com", stage: "Won", value: 500, source: "Referral" }),
  ]);
  const rows = database.deals.map((item) => presentDeal(database, item, today));
  assert.equal(sortDeals(rows, null), rows);

  const byEvent = sortDeals(rows, { key: "event", dir: "asc" }).map((item) => item.id);
  assert.deepEqual(byEvent, ["soon", "none", "late"]);

  const byValue = sortDeals(rows, { key: "value", dir: "desc" }).map((item) => item.id);
  assert.deepEqual(byValue, ["soon", "none", "late"]);

  const byFollowUp = sortDeals(rows, { key: "followUp", dir: "desc" }).map((item) => item.id);
  assert.equal(byFollowUp.at(-1), "none");
  assert.deepEqual(byFollowUp.slice(0, 2), ["late", "soon"]);

  const byOwner = sortDeals(rows, { key: "owner", dir: "asc" }).map((item) => item.ownerName);
  assert.deepEqual(byOwner, ["Ada Owner", "Ada Owner", "Bea Owner"]);

  const byStatus = sortDeals(rows, { key: "status", dir: "asc" }).map((item) => item.status);
  assert.ok(byStatus.indexOf("Overdue") < byStatus.indexOf("On Track"));

  const byStage = sortDeals(rows, { key: "stage", dir: "asc" }).map((item) => item.stage);
  assert.deepEqual(byStage, ["New Lead", "Quote Sent", "Won"]);

  const bySource = sortDeals(rows, { key: "source", dir: "asc" }).map((item) => item.source);
  assert.deepEqual(bySource, ["Referral", "Referral", "Website"]);
});
