import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { store } from "../store.ts";
import {
  ARCHWAY_LOCK_KEY,
  ARCHWAY_SESSION_KEY,
  ARCHWAY_TTL_SECONDS,
  archwayAuthDecision,
  epcsFromArchwayPayload,
  handleArchwayReads,
  ingestArchwayEvents,
  normalizeArchwayEpc,
  readArchwaySession,
  startArchwaySession,
  stopArchwaySession,
  type ArchwayDeps,
} from "./archway.ts";
import { createSheet, pauseSheet, sheetLinesFromGroups, type SheetLine } from "./pull-sheet.ts";
import { readSheet, saveSheet } from "./pull-store.ts";
import { identifyForPull } from "./rfid-service.ts";

const EPC_A = "E280116060000209A1B2C3D4";
const EPC_B = "E280116060000209A1B2C3D5";
const EPC_C = "E280116060000209A1B2C3D6";
const READS = "https://dash.example/api/warehouse/archway/reads";

function basic(user: string, pass: string): string {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
}

function qscLines(): SheetLine[] {
  return sheetLinesFromGroups([
    {
      id: "audio",
      name: "Audio",
      lines: [{ product: "QSC K12.2", quantity: "2", productId: "55", warehouse: "947" }],
    },
  ]);
}

function counter() {
  const calls: string[] = [];
  const identify = async (code: string) => {
    calls.push(code);
    return { ok: true as const, assetId: `asset-${code}`, productId: "55", productName: "QSC K12.2", serial: code };
  };
  return { calls, identify };
}

function deps(identify: ArchwayDeps["identify"], lines: SheetLine[] = qscLines()): ArchwayDeps {
  return { identify, linesFor: async () => lines };
}

function readerRequest(body: unknown, authorization?: string): Request {
  return new Request(READS, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function withWebhookEnv(fn: () => Promise<void>): Promise<void> {
  const previousUser = process.env.ARCHWAY_WEBHOOK_USER;
  const previousPass = process.env.ARCHWAY_WEBHOOK_PASS;
  process.env.ARCHWAY_WEBHOOK_USER = "r700";
  process.env.ARCHWAY_WEBHOOK_PASS = "arch-secret";
  try {
    await fn();
  } finally {
    if (previousUser === undefined) delete process.env.ARCHWAY_WEBHOOK_USER;
    else process.env.ARCHWAY_WEBHOOK_USER = previousUser;
    if (previousPass === undefined) delete process.env.ARCHWAY_WEBHOOK_PASS;
    else process.env.ARCHWAY_WEBHOOK_PASS = previousPass;
  }
}

test.describe("archway", { concurrency: false }, () => {
  test.afterEach(async () => {
    await store.del(ARCHWAY_SESSION_KEY);
    await store.del(ARCHWAY_LOCK_KEY);
  });

  test("basic auth fails closed when unconfigured and rejects missing or wrong credentials", async () => {
    const previousUser = process.env.ARCHWAY_WEBHOOK_USER;
    const previousPass = process.env.ARCHWAY_WEBHOOK_PASS;
    delete process.env.ARCHWAY_WEBHOOK_USER;
    delete process.env.ARCHWAY_WEBHOOK_PASS;
    try {
      const blocked = archwayAuthDecision(basic("r700", "arch-secret"));
      assert.equal(blocked.ok, false);
      if (!blocked.ok) assert.equal(blocked.status, 503);
      const missingConfig = archwayAuthDecision(null);
      assert.equal(missingConfig.ok, false);
      if (!missingConfig.ok) assert.equal(missingConfig.status, 503);
      const unconfigured = await handleArchwayReads(readerRequest([]));
      assert.equal(unconfigured.status, 503);
      assert.deepEqual(await unconfigured.json(), { ok: false, error: "Archway webhook is not configured." });

      process.env.ARCHWAY_WEBHOOK_USER = "r700";
      process.env.ARCHWAY_WEBHOOK_PASS = "   ";
      const blankPass = archwayAuthDecision(basic("r700", "arch-secret"));
      assert.equal(blankPass.ok, false);
      if (!blankPass.ok) assert.equal(blankPass.status, 503);

      process.env.ARCHWAY_WEBHOOK_USER = "";
      process.env.ARCHWAY_WEBHOOK_PASS = "arch-secret";
      const blankUser = archwayAuthDecision(basic("r700", "arch-secret"));
      assert.equal(blankUser.ok, false);
      if (!blankUser.ok) assert.equal(blankUser.status, 503);
    } finally {
      if (previousUser === undefined) delete process.env.ARCHWAY_WEBHOOK_USER;
      else process.env.ARCHWAY_WEBHOOK_USER = previousUser;
      if (previousPass === undefined) delete process.env.ARCHWAY_WEBHOOK_PASS;
      else process.env.ARCHWAY_WEBHOOK_PASS = previousPass;
    }

    await withWebhookEnv(async () => {
      const missing = await handleArchwayReads(readerRequest([]));
      assert.equal(missing.status, 401);
      const wrongPass = await handleArchwayReads(readerRequest([], basic("r700", "nope")));
      assert.equal(wrongPass.status, 401);
      const wrongUser = await handleArchwayReads(readerRequest([], basic("other", "arch-secret")));
      assert.equal(wrongUser.status, 401);
      const malformed = await handleArchwayReads(readerRequest("not-json", basic("nope", "nope")));
      assert.equal(malformed.status, 401);
      const valid = await handleArchwayReads(readerRequest([], basic("r700", "arch-secret")));
      assert.equal(valid.status, 200);
      assert.deepEqual(await valid.json(), { ok: true, applied: 0, duplicates: 0, ignored: "empty" });
      const caseHeader = await handleArchwayReads(readerRequest({}, `basic ${Buffer.from("r700:arch-secret").toString("base64")}`));
      assert.equal(caseHeader.status, 200);
    });
  });

  test("Impinj payloads yield 24-character EPCs from a single event, a batch, or an empty batch", () => {
    assert.equal(normalizeArchwayEpc(" 0x" + EPC_A.toLowerCase() + " "), EPC_A);
    assert.equal(normalizeArchwayEpc("E280116060000209A1B2C3"), "");
    assert.equal(normalizeArchwayEpc("not-a-tag"), "");

    assert.deepEqual(
      epcsFromArchwayPayload({
        hostname: "impinj-r700",
        eventType: "tagInventory",
        tagInventoryEvent: { epcHex: EPC_A.toLowerCase(), antennaPort: 1, peakRssiCdbm: -4500 },
      }),
      { epcs: [EPC_A], duplicates: 0 },
    );

    assert.deepEqual(
      epcsFromArchwayPayload([
        { tagInventoryEvent: { epcHex: EPC_A, antennaPort: 1 } },
        { epcHex: EPC_A.toLowerCase(), antennaPort: 2 },
        { tagInventoryEvent: { epcHex: ` ${EPC_B} ` }, epcHex: EPC_C, antennaPort: 3 },
        { eventType: "antennaConnected", antennaPort: 2 },
        { epcHex: "ABC" },
      ]),
      { epcs: [EPC_A, EPC_B], duplicates: 1 },
    );

    assert.deepEqual(epcsFromArchwayPayload([]), { epcs: [], duplicates: 0 });
    assert.deepEqual(epcsFromArchwayPayload({}), { epcs: [], duplicates: 0 });
    assert.deepEqual(epcsFromArchwayPayload({ eventType: "heartbeat" }), { epcs: [], duplicates: 0 });
    assert.deepEqual(epcsFromArchwayPayload({ events: [{ epcHex: EPC_C }] }), { epcs: [EPC_C], duplicates: 0 });
  });

  test("empty batches and reads with no active session return 200 and do not call Lasso", async () => {
    await withWebhookEnv(async () => {
      const seen = counter();
      const empty = await handleArchwayReads(readerRequest([], basic("r700", "arch-secret")), deps(seen.identify));
      assert.equal(empty.status, 200);
      assert.equal(seen.calls.length, 0);

      const idle = await handleArchwayReads(
        readerRequest([{ tagInventoryEvent: { epcHex: EPC_A, antennaPort: 1 } }], basic("r700", "arch-secret")),
        deps(seen.identify),
      );
      assert.equal(idle.status, 200);
      assert.deepEqual(await idle.json(), { ok: true, applied: 0, duplicates: 0, ignored: "no-session" });
      assert.equal(seen.calls.length, 0);
    });
  });

  test("the same EPC is claimed in Redis before Lasso, including a 3-antenna burst", async () => {
    const orderId = "arch-dedup";
    await saveSheet(createSheet(orderId, "pull"));
    await startArchwaySession({ orderId, kind: "pull", actor: { email: "alex@firstduecom.com", name: "Alex Ruiz" } });

    const events: string[] = [];
    const original = store.setNx.bind(store);
    store.setNx = async (key, value, ttlSeconds) => {
      if (key.startsWith("warehouse:archway:seen:")) events.push(`dedup:${ttlSeconds}`);
      return original(key, value, ttlSeconds);
    };
    const seen = counter();
    const identify = async (code: string) => {
      events.push("lasso");
      return seen.identify(code);
    };
    try {
      const burst = Array.from({ length: 12 }, (_, index) => ({
        eventType: "tagInventory",
        tagInventoryEvent: { epcHex: EPC_A.toLowerCase(), antennaPort: (index % 3) + 1 },
      }));
      const first = await ingestArchwayEvents(burst, deps(identify));
      assert.equal(first.body.applied, 1);
      assert.equal(first.body.duplicates, 11);
      assert.deepEqual(events, [`dedup:${ARCHWAY_TTL_SECONDS}`, "lasso"]);

      const again = await ingestArchwayEvents(
        [
          { epcHex: EPC_A, antennaPort: 2 },
          { tagInventoryEvent: { epcHex: EPC_B }, antennaPort: 3 },
        ],
        deps(identify),
      );
      assert.equal(again.body.applied, 1);
      assert.equal(again.body.duplicates, 1);
      assert.deepEqual(events, [`dedup:${ARCHWAY_TTL_SECONDS}`, "lasso", `dedup:${ARCHWAY_TTL_SECONDS}`, `dedup:${ARCHWAY_TTL_SECONDS}`, "lasso"]);
      assert.deepEqual(seen.calls, [EPC_A, EPC_B]);
    } finally {
      store.setNx = original;
    }

    const sheet = await readSheet(orderId, "pull");
    assert.equal(sheet?.scans.length, 2);
    assert.equal(sheet?.adds.length, 0);
    assert.equal(sheet?.scans[0]?.byName, "Alex Ruiz");
  });

  test("reads are ignored while the archway is stopped and applied after it is started", async () => {
    const orderId = "arch-gate";
    await saveSheet(createSheet(orderId, "return"));
    const seen = counter();
    const ignored = await ingestArchwayEvents([{ epcHex: EPC_A }], deps(seen.identify));
    assert.equal(ignored.body.ignored, "no-session");
    assert.equal(seen.calls.length, 0);
    assert.equal((await readSheet(orderId, "return"))?.scans.length, 0);

    await startArchwaySession({ orderId, kind: "return", actor: { email: "alex@firstduecom.com", name: "Alex Ruiz" } });
    const applied = await ingestArchwayEvents(
      { tagInventoryEvent: { epcHex: EPC_A.toLowerCase(), antennaPort: 1 } },
      deps(seen.identify),
    );
    assert.equal(applied.status, 200);
    assert.equal(applied.body.applied, 1);
    assert.equal(seen.calls.length, 1);
    assert.equal((await readSheet(orderId, "return"))?.scans.length, 1);
    const session = await readArchwaySession();
    assert.equal(session?.readCount, 1);
    assert.equal(session?.kind, "return");
    assert.ok(session?.lastReadAt);

    await stopArchwaySession({ orderId, kind: "return" });
    assert.equal(await readArchwaySession(), null);
    const afterStop = await ingestArchwayEvents([{ epcHex: EPC_B }], deps(seen.identify));
    assert.equal(afterStop.body.ignored, "no-session");
    assert.equal(seen.calls.length, 1);
    assert.equal((await readSheet(orderId, "return"))?.scans.length, 1);
  });

  test("starting on another sheet takes over, and a fresh start counts the tag again", async () => {
    const first = "arch-take-a";
    const second = "arch-take-b";
    await saveSheet(createSheet(first, "pull"));
    await saveSheet(createSheet(second, "pull"));
    const seen = counter();
    await startArchwaySession({ orderId: first, kind: "pull", actor: { email: "a@firstduecom.com", name: "Alex" } });
    await ingestArchwayEvents([{ epcHex: EPC_A }], deps(seen.identify));

    const switched = await startArchwaySession({ orderId: second, kind: "pull", actor: { email: "n@firstduecom.com", name: "Nate" } });
    assert.deepEqual(switched.replaced, { orderId: first, kind: "pull" });
    assert.equal(switched.session.readCount, 0);
    const landed = await ingestArchwayEvents([{ epcHex: EPC_B }], deps(seen.identify));
    assert.equal(landed.body.applied, 1);
    assert.equal((await readSheet(first, "pull"))?.scans.length, 1);
    assert.equal((await readSheet(second, "pull"))?.scans[0]?.code, EPC_B);
    assert.equal((await readSheet(second, "pull"))?.scans[0]?.byName, "Nate");

    const again = await startArchwaySession({ orderId: second, kind: "pull", actor: { email: "n@firstduecom.com", name: "Nate" } });
    assert.equal(again.replaced, null);
    assert.equal(again.session.readCount, 1);

    await stopArchwaySession({ orderId: second, kind: "pull" });
    await startArchwaySession({ orderId: second, kind: "pull", actor: { email: "n@firstduecom.com", name: "Nate" } });
    const recounted = await ingestArchwayEvents([{ epcHex: EPC_B }], deps(seen.identify));
    assert.equal(recounted.body.applied, 1);
    assert.equal(seen.calls.filter((code) => code === EPC_B).length, 2);
  });

  test("a paused sheet does not accept archway reads, and the session TTL is 30 minutes", async () => {
    const orderId = "arch-paused";
    await saveSheet(pauseSheet(createSheet(orderId, "pull"), "2026-12-18T12:00:00.000Z"));
    await assert.rejects(
      () => startArchwaySession({ orderId, kind: "pull", actor: { email: "a@firstduecom.com", name: "Alex" } }),
      /Resume the sheet before starting the archway/,
    );

    await saveSheet(createSheet(orderId, "pull"));
    const ttls: number[] = [];
    const original = store.set.bind(store);
    store.set = async (key, value, ttlSeconds) => {
      if (key === ARCHWAY_SESSION_KEY && typeof ttlSeconds === "number") ttls.push(ttlSeconds);
      return original(key, value, ttlSeconds);
    };
    try {
      await startArchwaySession({ orderId, kind: "pull", actor: { email: "a@firstduecom.com", name: "Alex" } });
      assert.equal(ttls.at(-1), 30 * 60);
      assert.equal(ARCHWAY_TTL_SECONDS, 30 * 60);
      await saveSheet(pauseSheet((await readSheet(orderId, "pull"))!, "2026-12-18T12:05:00.000Z"));
      const seen = counter();
      const paused = await ingestArchwayEvents([{ tagInventoryEvent: { epcHex: EPC_A } }], deps(seen.identify));
      assert.equal(paused.body.ignored, "sheet-not-active");
      assert.equal(seen.calls.length, 0);
      assert.equal((await readSheet(orderId, "pull"))?.scans.length, 0);
    } finally {
      store.set = original;
    }
  });

  test("an archway read uses the handheld lookup and only saves the sheet", async () => {
    const orderId = "arch-sample";
    const previousKey = process.env.LASSO_API_KEY;
    delete process.env.LASSO_API_KEY;
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = async (...args) => {
      fetches += 1;
      return originalFetch(...args);
    };
    try {
      await saveSheet(createSheet(orderId, "pull"));
      await startArchwaySession({ orderId, kind: "pull", actor: { email: "a@firstduecom.com", name: "Alex" } });
      const lines = sheetLinesFromGroups([
        {
          id: "cases",
          name: "Cases",
          lines: [{ product: "Show Workbox", quantity: "1", productId: "", warehouse: "" }],
        },
      ]);
      const result = await ingestArchwayEvents([{ tagInventoryEvent: { epcHex: EPC_A, antennaPort: 2 } }], {
        linesFor: async () => lines,
        identify: identifyForPull,
      });
      assert.equal(result.body.applied, 1);
      const sheet = await readSheet(orderId, "pull");
      assert.equal(sheet?.scans[0]?.productName, "Show Workbox");
      assert.equal(sheet?.scans[0]?.code, EPC_A);
      assert.equal(sheet?.adds.length, 0);
      assert.equal(fetches, 0);
    } finally {
      globalThis.fetch = originalFetch;
      if (previousKey === undefined) delete process.env.LASSO_API_KEY;
      else process.env.LASSO_API_KEY = previousKey;
    }

    const source = readFileSync(new URL("./archway.ts", import.meta.url), "utf8");
    const shared = readFileSync(new URL("./sheet-scan.ts", import.meta.url), "utf8");
    assert.equal(/\bsendWarehouseAdd\b|\blassoRequest\b|\bapproveAdd\b/.test(source), false);
    assert.equal(/\bsendWarehouseAdd\b|\blassoRequest\b|\bapproveAdd\b/.test(shared), false);
  });
});
