import assert from "node:assert/strict";
import test from "node:test";
import demoIndex from "../../fixtures/crm-pl-demo-index.json" with { type: "json" };
import { store } from "../store.ts";
import { parseProjectPl, parseProjectPlIndex, PL_INDEX_KEY, PL_STATUS_OVERRIDES_KEY, plEventKey } from "./pl.ts";
import { loadProjectPlIndex, setProjectPlStatus } from "./pl-store.ts";
import {
  applyIndexStatusOverrides,
  applyRecordStatusOverride,
  filterProjectPlEvents,
  nextCloseOutStatus,
  parseStatusOverrides,
  withStatusOverride,
} from "./pl-status.ts";
import eventFixture from "../../fixtures/crm-pl-event.json" with { type: "json" };
import { demoProjectPlEvent, demoProjectPlEventIds } from "./demo-pl.ts";
import { projectPlSummary } from "./pl.ts";

test("status overrides persist as a map and win over a later box sync", () => {
  assert.equal(PL_STATUS_OVERRIDES_KEY, "crm:pl:status-overrides");
  const overrides = withStatusOverride({}, "1021467", "Final", "fetcho@firstduecom.com", "2026-12-26T00:00:00.000Z");
  assert.deepEqual(overrides["1021467"], {
    status: "Final",
    updatedAt: "2026-12-26T00:00:00.000Z",
    updatedBy: "fetcho@firstduecom.com",
  });

  const parsed = parseStatusOverrides(overrides);
  assert.equal(parsed["1021467"]?.status, "Final");
  assert.deepEqual(parseStatusOverrides({ bad: { status: "Nope" }, "1021467": overrides["1021467"] }), parsed);

  const synced = parseProjectPlIndex({
    ...demoIndex,
    events: demoIndex.events.map((event) => (
      event.lassoEventId === "1021467" ? { ...event, status: "In progress" } : event
    )),
  });
  assert.equal(synced.events.find((event) => event.lassoEventId === "1021467")?.status, "In progress");
  const merged = applyIndexStatusOverrides(synced, parsed);
  assert.equal(merged.events.find((event) => event.lassoEventId === "1021467")?.status, "Final");
  assert.equal(merged.events.find((event) => event.lassoEventId === "1022001")?.status, "Estimate");

  const record = applyRecordStatusOverride(parseProjectPl(eventFixture), parsed);
  assert.equal(record.status, "Final");
  assert.equal(record.lassoEventId, "1021467");
});

test("close-out can mark Estimate or In progress Final and reopen to In progress", () => {
  assert.equal(nextCloseOutStatus("In progress", "Final"), "Final");
  assert.equal(nextCloseOutStatus("Estimate", "Final"), "Final");
  assert.equal(nextCloseOutStatus("Final", "In progress"), "In progress");
  const index = parseProjectPlIndex(demoIndex);
  assert.equal(filterProjectPlEvents(index.events, "open").length, 2);
  assert.equal(filterProjectPlEvents(index.events, "final").length, 1);
  assert.equal(filterProjectPlEvents(index.events, "all").length, 3);
});

test("demo projects include itemized charges that match the demo index", () => {
  const index = parseProjectPlIndex(demoIndex);
  assert.deepEqual(demoProjectPlEventIds().sort(), ["1021467", "1021880", "1022001"]);
  for (const event of index.events) {
    const fixture = demoProjectPlEvent(event.lassoEventId);
    assert.ok(fixture, event.lassoEventId);
    const record = parseProjectPl(fixture);
    assert.ok(record.expenses.length > 0, event.eventName);
    assert.deepEqual(projectPlSummary(record), event);
  }
});

test("Mark Final writes the event, the index, and the override map", async () => {
  const previousDemo = process.env.DEMO_MODE;
  process.env.DEMO_MODE = "true";
  await store.set(PL_INDEX_KEY, JSON.stringify(demoIndex));
  await store.set(plEventKey("1021467"), JSON.stringify(eventFixture));
  await store.del(PL_STATUS_OVERRIDES_KEY);

  const saved = await setProjectPlStatus({
    lassoEventId: "1021467",
    status: "Final",
    updatedBy: "fetcho@firstduecom.com",
  });
  assert.equal(saved.status, "Final");

  const storedIndex = parseProjectPlIndex(JSON.parse((await store.get(PL_INDEX_KEY)) ?? "null") as unknown);
  assert.equal(storedIndex.events.find((event) => event.lassoEventId === "1021467")?.status, "Final");
  const storedEvent = parseProjectPl(JSON.parse((await store.get(plEventKey("1021467"))) ?? "null") as unknown);
  assert.equal(storedEvent.status, "Final");
  const overrides = parseStatusOverrides(JSON.parse((await store.get(PL_STATUS_OVERRIDES_KEY)) ?? "null") as unknown);
  assert.equal(overrides["1021467"]?.status, "Final");
  assert.equal(overrides["1021467"]?.updatedBy, "fetcho@firstduecom.com");

  await store.set(PL_INDEX_KEY, JSON.stringify({
    ...demoIndex,
    events: demoIndex.events.map((event) => (
      event.lassoEventId === "1021467" ? { ...event, status: "In progress" } : event
    )),
  }));
  const loaded = await loadProjectPlIndex();
  assert.equal(loaded.status, "ready");
  if (loaded.status === "ready") {
    assert.equal(loaded.index.events.find((event) => event.lassoEventId === "1021467")?.status, "Final");
  }

  if (previousDemo === undefined) delete process.env.DEMO_MODE;
  else process.env.DEMO_MODE = previousDemo;
});
