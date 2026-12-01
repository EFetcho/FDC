import assert from "node:assert/strict";
import test from "node:test";
import { readStoredCrm } from "./db.ts";
import {
  ESTIMATED_VALUE_INPUT,
  ESTIMATED_VALUE_RANGE_MESSAGE,
  MAX_ESTIMATED_VALUE,
  estimatedValueIssue,
  storedDealValueAllowed,
} from "./money.ts";
import { applyDealPatch, createDeal, dealFromJson, patchFromJson } from "./mutate.ts";
import { buildSeed } from "./seed.ts";

const today = "2026-11-30";
const actor = { email: "fetcho@fdcav.com", name: "Eric Fetcho" };
const now = new Date("2026-11-30T16:00:00Z");
const LEANSCAPER = "2027 Leanscaper Revenue Intensive";
const STORED_VALUE = 149496.18;

test("estimated value input and messages allow up to $500,000", () => {
  assert.equal(MAX_ESTIMATED_VALUE, 500_000);
  assert.equal(ESTIMATED_VALUE_INPUT.max, 500_000);
  assert.equal(ESTIMATED_VALUE_INPUT.min, 0);
  assert.equal(ESTIMATED_VALUE_INPUT.step, "any");
  assert.equal(estimatedValueIssue(0), null);
  assert.equal(estimatedValueIssue(100_000), null);
  assert.equal(estimatedValueIssue(100_000.01), null);
  assert.equal(estimatedValueIssue(STORED_VALUE), null);
  assert.equal(estimatedValueIssue(500_000), null);
  assert.equal(estimatedValueIssue(500_000.004), null);
  assert.equal(estimatedValueIssue(500_000.01), ESTIMATED_VALUE_RANGE_MESSAGE);
  assert.equal(estimatedValueIssue(500_001), ESTIMATED_VALUE_RANGE_MESSAGE);
  assert.match(estimatedValueIssue(-1) ?? "", /dollar amount/);
  assert.match(estimatedValueIssue(Number.NaN) ?? "", /dollar amount/);
});

test("stored Leanscaper deal loads and still edits", () => {
  const db = buildSeed(today);
  const stored = db.deals.find((deal) => deal.eventName === LEANSCAPER);
  assert.ok(stored);
  assert.equal(stored.value, STORED_VALUE);
  assert.equal(storedDealValueAllowed(stored.value), true);
  for (const deal of db.deals) assert.equal(storedDealValueAllowed(deal.value), true, deal.eventName);

  const loaded = readStoredCrm(JSON.stringify(db));
  const fromDisk = loaded.deals.find((deal) => deal.id === "deal-leanscaper-2027");
  assert.equal(fromDisk?.value, STORED_VALUE);
  assert.equal(fromDisk?.eventName, LEANSCAPER);

  const over = structuredClone(db);
  const target = over.deals.find((deal) => deal.id === "deal-leanscaper-2027");
  assert.ok(target);
  target.value = 500_000.01;
  assert.throws(() => readStoredCrm(JSON.stringify(over)), /could not be read/);

  const edited = applyDealPatch(db, "deal-leanscaper-2027", { venue: "Grand Wayne Convention Center" }, actor, now);
  assert.equal(edited.value, STORED_VALUE);
  assert.equal(edited.eventName, LEANSCAPER);

  const kept = applyDealPatch(db, "deal-leanscaper-2027", { value: STORED_VALUE }, actor, now);
  assert.equal(kept.value, STORED_VALUE);

  const raised = applyDealPatch(db, "deal-leanscaper-2027", { value: 500_000 }, actor, now);
  assert.equal(raised.value, 500_000);
  assert.throws(() => applyDealPatch(db, "deal-leanscaper-2027", { value: 500_000.01 }, actor, now), /\$500,000/);
});

test("create and API payloads accept $500,000 and reject anything above", () => {
  const db = buildSeed(today);
  const created = createDeal(
    db,
    {
      eventName: "Summit AV Hold",
      companyId: "co-leanscaper",
      contactId: "ct-leanscaper",
      eventStart: "2027-09-01",
      value: 500_000,
      ownerEmail: actor.email,
    },
    actor,
    now,
  );
  assert.equal(created.deal.value, 500_000);

  const cents = createDeal(
    db,
    {
      eventName: "Leanscaper Copy",
      companyId: "co-leanscaper",
      contactId: "ct-leanscaper",
      eventStart: "2027-09-02",
      value: STORED_VALUE,
      ownerEmail: actor.email,
    },
    actor,
    now,
  );
  assert.equal(cents.deal.value, STORED_VALUE);

  assert.throws(
    () =>
      createDeal(
        db,
        {
          eventName: "Too High",
          companyId: "co-leanscaper",
          contactId: "ct-leanscaper",
          eventStart: "2027-09-03",
          value: 500_000.01,
          ownerEmail: actor.email,
        },
        actor,
        now,
      ),
    /\$500,000/,
  );

  assert.equal(dealFromJson({ eventName: "Ok", eventStart: "2027-09-01", value: "149496.18" }).value, STORED_VALUE);
  assert.equal(dealFromJson({ eventName: "Ok", eventStart: "2027-09-01", value: 500_000 }).value, 500_000);
  assert.throws(() => dealFromJson({ eventName: "Ok", eventStart: "2027-09-01", value: "500001" }), /\$500,000/);
  assert.equal(patchFromJson({ value: "149496.18" }).value, STORED_VALUE);
  assert.equal(patchFromJson({ value: 100_001 }).value, 100_001);
  assert.throws(() => patchFromJson({ value: 500_000.01 }), /\$500,000/);
  assert.throws(() => patchFromJson({ venue: "Hall", value: "nope" }), /dollar amount/);
});
