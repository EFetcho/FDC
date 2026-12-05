import assert from "node:assert/strict";
import test from "node:test";
import { recentActionCount } from "./audit.ts";
import { addTouch, applyDealPatch, createDeal, markDealWon, patchFromJson, saveTeam, wonMarkFromJson } from "./mutate.ts";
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

test("wonVia is recorded on the win and a Redis-already-won deal still logs the source", () => {
  const db = buildSeed(today);
  const plain = applyDealPatch(db, "deal-embassy-gala", { stage: "Won" }, actor, now);
  assert.equal(plain.wonVia, undefined);
  assert.equal(plain.activities.at(-1)?.text, "Moved from Discovery / Site Visit to Won.");
  const plainStage = db.audit.find((entry) => entry.action === "deal.stage" && entry.dealId === "deal-embassy-gala" && entry.at === now.toISOString());
  assert.equal(plainStage?.newValue, "Won");
  assert.match(plainStage?.summary ?? "", /to Won\.$/);
  assert.equal(db.audit.some((entry) => entry.dealId === "deal-embassy-gala" && entry.field === "wonVia"), false);

  const tagged = applyDealPatch(db, "deal-parkview-summit", { stage: "Won", wonVia: "lasso" }, actor, now);
  assert.equal(tagged.wonVia, "lasso");
  assert.equal(tagged.activities.at(-1)?.text, "Moved from Quote Sent to Won (via Lasso approval).");
  const stage = db.audit.find((entry) => entry.action === "deal.stage" && entry.dealId === "deal-parkview-summit" && entry.at === now.toISOString());
  assert.equal(stage?.oldValue, "Quote Sent");
  assert.equal(stage?.newValue, "Won (via Lasso approval)");
  const source = db.audit.find((entry) => entry.field === "wonVia" && entry.dealId === "deal-parkview-summit" && entry.at === now.toISOString());
  assert.equal(source?.oldValue, "None");
  assert.equal(source?.newValue, "lasso");

  const cleared = applyDealPatch(db, "deal-parkview-summit", { stage: "Negotiating" }, actor, now);
  assert.equal(cleared.stage, "Negotiating");
  assert.equal(cleared.wonVia, undefined);
  assert.equal(cleared.wonAt, undefined);

  const sweet = db.deals.find((deal) => deal.id === "deal-sweetwater");
  if (!sweet) throw new Error("missing seed deal");
  sweet.stage = "Won";
  sweet.wonVia = "  LASSO " as "lasso";
  const announced = markDealWon(db, "deal-sweetwater", undefined, actor, now);
  assert.equal(announced.stage, "Won");
  assert.equal(announced.wonVia, "lasso");
  const announcedLog = db.audit.find((entry) => entry.dealId === "deal-sweetwater" && entry.field === "wonVia" && entry.at === now.toISOString());
  assert.equal(announcedLog?.newValue, "Won (via Lasso approval)");
  assert.match(announcedLog?.summary ?? "", /Marked Sweetwater Holiday Party won \(via Lasso approval\)\./);
  assert.equal(announced.activities.at(-1)?.text, "Marked won (via Lasso approval).");

  const emailed = markDealWon(db, "deal-embassy-gala", "email", actor, now);
  assert.equal(emailed.wonVia, "email");
  assert.match(db.audit.find((entry) => entry.dealId === "deal-embassy-gala" && entry.field === "wonVia" && entry.newValue === "email")?.summary ?? "", /None → email/);

  assert.equal(patchFromJson({ stage: "Won", wonVia: " Email " }).wonVia, "email");
  assert.throws(() => patchFromJson({ wonVia: "phone" }), /lasso or email/);
  assert.deepEqual(wonMarkFromJson({ dealId: " deal-sweetwater ", wonVia: "email" }), { dealId: "deal-sweetwater", wonVia: "email" });
  assert.deepEqual(wonMarkFromJson({ dealId: "deal-sweetwater" }), { dealId: "deal-sweetwater" });
  assert.throws(() => wonMarkFromJson({ wonVia: "lasso" }), /dealId/);
  assert.throws(() => wonMarkFromJson({ dealId: "deal-sweetwater", wonVia: "fax" }), /wonVia/);

  const created = createDeal(
    db,
    {
      eventName: "Approved Lobby Launch",
      companyName: "New Venue Co",
      contactName: "Riley Quinn",
      eventStart: "2027-01-12",
      value: 5400,
      stage: "Won",
      wonVia: "email",
      ownerEmail: "jordan.hale@fdcav.com",
    },
    actor,
    now,
  );
  assert.equal(created.deal.wonVia, "email");
  assert.match(db.audit[0]?.summary ?? "", /Won \(via email approval\)\./);
  assert.throws(
    () =>
      createDeal(
        db,
        {
          eventName: "Open Lobby Launch",
          companyName: "New Venue Co",
          contactName: "Riley Quinn",
          eventStart: "2027-01-12",
          value: 5400,
          wonVia: "lasso",
          ownerEmail: "jordan.hale@fdcav.com",
        },
        actor,
        now,
      ),
    /only saved when the deal is Won/,
  );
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
