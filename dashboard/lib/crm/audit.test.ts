import assert from "node:assert/strict";
import test from "node:test";
import { recentActionCount } from "./audit.ts";
import { addTouch, applyDealPatch, createDeal, saveTeam } from "./mutate.ts";
import { buildSeed } from "./seed.ts";

const today = "2026-11-30";
const actor = { email: "fetcho@fdcav.com", name: "Eric Fetcho" };
const now = new Date("2026-11-30T16:00:00Z");

test("seed includes a change log and last-active times", () => {
  const db = buildSeed(today);
  assert.equal(db.audit.length >= 5, true);
  assert.equal(db.presence.length, 3);
  assert.equal(db.audit.some((entry) => entry.action === "deal.stage" && entry.oldValue === "Contacted"), true);
  assert.equal(db.audit.some((entry) => entry.action === "deal.value" && entry.oldValue === "$38,400" && entry.newValue === "$41,200"), true);
  assert.equal(db.audit.some((entry) => entry.action === "deal.followup"), true);
  assert.ok(db.presence.find((person) => person.email === "priya.shah@fdcav.com")?.lastSignInAt);
});

test("deal edits record old and new values", () => {
  const db = buildSeed(today);
  const before = db.audit.length;
  applyDealPatch(db, "deal-parkview-summit", { value: 45000, followUpDate: "2026-12-10" }, actor, now);
  const value = db.audit.find((entry) => entry.action === "deal.value" && entry.dealId === "deal-parkview-summit" && entry.newValue === "$45,000");
  const follow = db.audit.find((entry) => entry.action === "deal.followup" && entry.dealId === "deal-parkview-summit" && entry.at === now.toISOString());
  assert.equal(value?.oldValue, "$41,200");
  assert.equal(follow?.oldValue, "2026-12-06");
  assert.equal(follow?.newValue, "2026-12-10");
  applyDealPatch(db, "deal-embassy-gala", { stage: "Quote Sent" }, actor, now);
  const stage = db.audit.find((entry) => entry.action === "deal.stage" && entry.dealId === "deal-embassy-gala" && entry.newValue === "Quote Sent");
  assert.equal(stage?.oldValue, "Discovery / Site Visit");
  assert.equal(db.audit.length > before, true);
});

test("new leads, notes, and role changes are logged", () => {
  const db = buildSeed(today);
  const created = createDeal(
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
    now,
  );
  assert.equal(db.audit[0]?.action, "deal.created");
  assert.equal(db.audit[0]?.dealId, created.deal.id);
  addTouch(db, created.deal.id, { kind: "note", text: "Asked for a site plan." }, actor, now);
  assert.equal(db.audit[0]?.action, "deal.note");
  assert.match(db.audit[0]?.newValue ?? "", /site plan/);
  saveTeam(
    db,
    db.team.map((member) => (member.email === "jordan.hale@fdcav.com" ? { ...member, role: "ADMIN" } : member)),
    actor,
    now,
  );
  const role = db.audit.find((entry) => entry.action === "team.role" && entry.newValue === "ADMIN");
  assert.equal(role?.oldValue, "SALES");
  assert.equal(recentActionCount(db.audit, actor.email, now) >= 1, true);
});
