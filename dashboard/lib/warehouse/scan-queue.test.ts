import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptReads,
  drainQueue,
  emptyQueue,
  outcomeFromLookup,
  retryFailed,
  runRead,
  splitReads,
  type ScanQueue,
} from "./scan-queue.ts";

const EPC_A = "E280116060000209A1B2C3D4";
const EPC_B = "E280116060000209A1B2C3D5";
const EPC_C = "E280116060000209A1B2C3D6";

test("reads split on Enter, Tab, and newline, and on a 24-character EPC run", () => {
  assert.deepEqual(splitReads(`${EPC_A}\n${EPC_B}\r\n`), [EPC_A, EPC_B]);
  assert.deepEqual(splitReads(`${EPC_A}\t${EPC_B}`), [EPC_A, EPC_B]);
  assert.deepEqual(splitReads(`${EPC_A} ${EPC_B}`), [EPC_A, EPC_B]);
  assert.deepEqual(splitReads(`${EPC_A}${EPC_B}`), [EPC_A, EPC_B]);
  assert.deepEqual(splitReads(`${EPC_A}${EPC_B}\nFD-QSC-1001`), [EPC_A, EPC_B, "FD-QSC-1001"]);
  assert.deepEqual(splitReads("  FD-QSC-1001  "), ["FD-QSC-1001"]);
});

test("the same tag in a session is counted once and not queued again", () => {
  const first = acceptReads(emptyQueue(), `${EPC_A.toLowerCase()}\n${EPC_B}`);
  assert.deepEqual(first.items.map((item) => item.code), [EPC_A, EPC_B]);
  assert.equal(first.duplicateCount, 0);
  assert.equal(first.items.every((item) => item.status === "queued"), true);

  const second = acceptReads(first, `${EPC_A}\n${EPC_A}\n${EPC_C}`);
  assert.deepEqual(second.items.map((item) => item.code), [EPC_A, EPC_B, EPC_C]);
  assert.equal(second.duplicateCount, 2);
  assert.equal(second.items.filter((item) => item.status === "queued").length, 3);
});

test("tags are looked up one at a time and a failure stays on the list", async () => {
  const queue = acceptReads(emptyQueue(), `${EPC_A}\n${EPC_B}\n${EPC_C}`);
  const started: string[] = [];
  let releaseFirst: (() => void) | null = null;
  const store = { current: queue };
  const seen: string[][] = [];

  const drain = drainQueue({
    snapshot: () => store.current,
    replace: (next) => {
      store.current = next;
      seen.push(next.items.map((item) => `${item.code}:${item.status}`));
    },
    delay: async () => {},
    gapMs: 0,
    process: (code) => {
      started.push(code);
      if (code === EPC_A) {
        return new Promise((resolve) => {
          releaseFirst = () => resolve({ ok: true, transient: false, message: "QSC" });
        });
      }
      if (code === EPC_B) return Promise.resolve({ ok: false, transient: false, message: "No asset uses that tag." });
      return Promise.resolve({ ok: true, transient: false, message: "Epson" });
    },
  });

  await Promise.resolve();
  assert.deepEqual(started, [EPC_A]);
  assert.equal(store.current.items.find((item) => item.code === EPC_B)?.status, "queued");
  releaseFirst?.();
  await drain;

  assert.deepEqual(started, [EPC_A, EPC_B, EPC_C]);
  assert.equal(store.current.items.find((item) => item.code === EPC_A)?.status, "done");
  assert.equal(store.current.items.find((item) => item.code === EPC_B)?.status, "error");
  assert.equal(store.current.items.find((item) => item.code === EPC_B)?.message, "No asset uses that tag.");
  assert.equal(store.current.items.find((item) => item.code === EPC_C)?.status, "done");
  assert.equal(store.current.items.length, 3);
  assert.equal(seen.some((row) => row.includes(`${EPC_B}:working`) && row.includes(`${EPC_C}:queued`)), true);
});

test("a busy Lasso call is retried and then kept if it still fails", async () => {
  const waits: number[] = [];
  let calls = 0;
  const recovered = await runRead(
    async () => {
      calls += 1;
      if (calls < 3) return { ok: false, transient: true, message: "Lasso is busy. Trying again." };
      return { ok: true, transient: false, message: "Found" };
    },
    { delay: async (ms) => { waits.push(ms); }, retryDelayMs: 25 },
  );
  assert.equal(recovered.ok, true);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [25, 25]);

  let failures = 0;
  const givenUp = await runRead(
    async () => {
      failures += 1;
      throw new Error("Lasso is limiting requests.");
    },
    { delay: async () => {}, retries: 2, retryDelayMs: 0 },
  );
  assert.equal(failures, 3);
  assert.equal(givenUp.ok, false);
  assert.equal(givenUp.message, "Lasso is limiting requests.");

  const kept = acceptReads(emptyQueue(), EPC_A);
  const store = { current: kept };
  await drainQueue({
    snapshot: () => store.current,
    replace: (next) => { store.current = next; },
    delay: async () => {},
    gapMs: 0,
    retries: 1,
    process: async () => ({ ok: false, transient: true, message: "Lasso is busy. Trying again." }),
  });
  assert.equal(store.current.items[0]?.status, "error");
  assert.equal(store.current.items[0]?.message, "Lasso is busy. Trying again.");
  const retried = retryFailed(store.current);
  assert.equal(retried.items[0]?.status, "queued");
  assert.equal(retried.items[0]?.code, EPC_A);
});

test("lookup responses distinguish a missing tag from a busy Lasso", () => {
  assert.deepEqual(outcomeFromLookup(200, { ok: true, asset: { productName: "QSC K12.2" } }, EPC_A), {
    ok: true,
    transient: false,
    message: "QSC K12.2",
  });
  assert.equal(outcomeFromLookup(200, { ok: false, message: "No asset uses that barcode." }, EPC_A).transient, false);
  assert.equal(outcomeFromLookup(200, { ok: false, message: "No asset uses that barcode." }, EPC_A).message, "No asset uses that tag.");
  assert.equal(outcomeFromLookup(429, { error: "Lasso is limiting requests." }, EPC_A).transient, true);
  assert.equal(outcomeFromLookup(401, { error: "Sign in required." }, EPC_A).transient, false);
});

test("a stopped drain leaves the unread tags queued", async () => {
  const queue = acceptReads(emptyQueue(), `${EPC_A}\n${EPC_B}`);
  const store: { current: ScanQueue } = { current: queue };
  let release: (() => void) | null = null;
  let stopped = false;
  const drain = drainQueue({
    snapshot: () => store.current,
    replace: (next) => { store.current = next; },
    delay: async () => {},
    stopped: () => stopped,
    process: () => new Promise((resolve) => {
      release = () => {
        stopped = true;
        resolve({ ok: true, transient: false, message: "Found" });
      };
    }),
  });
  await Promise.resolve();
  release?.();
  await drain;
  assert.equal(store.current.items.find((item) => item.code === EPC_A)?.status, "queued");
  assert.equal(store.current.items.find((item) => item.code === EPC_B)?.status, "queued");
});
