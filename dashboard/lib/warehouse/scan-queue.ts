import { isEpc, normalizeEpc } from "./rfid";

/** EPC Gen2 codes in this app are 24 hex characters. */
export const EPC_LENGTH = 24;

/** Pause between tags so a 30-tag pull does not stampede Lasso. */
export const QUEUE_GAP_MS = 200;

/** Wait before a retry of a busy or dropped Lasso call. */
export const QUEUE_RETRY_DELAY_MS = 400;

/** Extra tries after the first attempt. A read is never removed. */
export const QUEUE_RETRIES = 2;

export type TagStatus = "queued" | "working" | "done" | "error";

export type TagRead = {
  id: string;
  code: string;
  status: TagStatus;
  message: string;
};

export type ScanQueue = {
  items: TagRead[];
  duplicateCount: number;
};

export type ReadOutcome = {
  ok: boolean;
  transient: boolean;
  message: string;
};

export function emptyQueue(): ScanQueue {
  return { items: [], duplicateCount: 0 };
}

/**
 * One wedge dump can hold several tags. Terminators split the reads.
 * A run of hex with no terminator is split on the 24-character EPC length.
 */
export function splitReads(raw: string): string[] {
  const parts = raw.split(/[\r\n\t ]+/).map((part) => part.trim()).filter(Boolean);
  const reads: string[] = [];
  for (const part of parts) {
    if (/^[0-9a-fA-F]+$/.test(part) && part.length > EPC_LENGTH && part.length % EPC_LENGTH === 0) {
      for (let index = 0; index < part.length; index += EPC_LENGTH) {
        reads.push(part.slice(index, index + EPC_LENGTH));
      }
      continue;
    }
    reads.push(part);
  }
  return reads;
}

export function normalizeRead(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (isEpc(trimmed)) return normalizeEpc(trimmed);
  return trimmed;
}

export function acceptReads(queue: ScanQueue, raw: string): ScanQueue {
  let duplicateCount = queue.duplicateCount;
  const items = queue.items.slice();
  const seen = new Set(items.map((item) => item.code));
  for (const piece of splitReads(raw)) {
    const code = normalizeRead(piece);
    if (!code) continue;
    if (seen.has(code)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(code);
    items.push({ id: code, code, status: "queued", message: "" });
  }
  return { items, duplicateCount };
}

export function retryFailed(queue: ScanQueue): ScanQueue {
  return {
    ...queue,
    items: queue.items.map((item) => (item.status === "error" ? { ...item, status: "queued", message: "" } : item)),
  };
}

function mark(queue: ScanQueue, id: string, patch: Partial<TagRead>): ScanQueue {
  if (!queue.items.some((item) => item.id === id)) return queue;
  return {
    ...queue,
    items: queue.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
  };
}

export function outcomeFromLookup(
  status: number,
  body: { ok?: boolean; message?: string; error?: string; asset?: { productName?: string } },
  code: string,
): ReadOutcome {
  if (status === 429 || status === 502 || status === 503 || status === 504 || status >= 500 || status === 0) {
    return { ok: false, transient: true, message: body.error || body.message || "Lasso is busy. Trying again." };
  }
  if (status !== 200) {
    return { ok: false, transient: false, message: body.error || body.message || "That read did not finish." };
  }
  if (body.ok === true) {
    return { ok: true, transient: false, message: body.asset?.productName?.trim() || "Found in Lasso" };
  }
  let message = body.message || body.error || "That tag was not accepted.";
  if (isEpc(code) && message === "No asset uses that barcode.") message = "No asset uses that tag.";
  return { ok: false, transient: false, message };
}

export async function runRead(
  attempt: () => Promise<ReadOutcome>,
  options: { retries?: number; delay: (ms: number) => Promise<void>; retryDelayMs?: number },
): Promise<ReadOutcome> {
  const retries = options.retries ?? QUEUE_RETRIES;
  const retryDelayMs = options.retryDelayMs ?? QUEUE_RETRY_DELAY_MS;
  let last: ReadOutcome = { ok: false, transient: true, message: "That read did not finish." };
  for (let tryNumber = 0; tryNumber <= retries; tryNumber += 1) {
    if (tryNumber > 0) await options.delay(retryDelayMs);
    try {
      last = await attempt();
    } catch (error) {
      last = {
        ok: false,
        transient: true,
        message: error instanceof Error ? error.message : "That read did not finish.",
      };
    }
    if (last.ok || !last.transient) return last;
  }
  return last;
}

/**
 * One tag at a time. New reads that arrive mid-run stay queued.
 * A stopped run leaves every unread tag in the list.
 */
export async function drainQueue(options: {
  snapshot: () => ScanQueue;
  replace: (queue: ScanQueue) => void;
  process: (code: string) => Promise<ReadOutcome>;
  delay: (ms: number) => Promise<void>;
  stopped?: () => boolean;
  gapMs?: number;
  retries?: number;
}): Promise<void> {
  const gapMs = options.gapMs ?? QUEUE_GAP_MS;
  while (!options.stopped?.()) {
    const next = options.snapshot().items.find((item) => item.status === "queued");
    if (!next) return;
    options.replace(mark(options.snapshot(), next.id, { status: "working", message: "" }));
    const outcome = await runRead(() => options.process(next.code), {
      retries: options.retries,
      delay: options.delay,
    });
    if (options.stopped?.()) {
      options.replace(mark(options.snapshot(), next.id, { status: "queued", message: "" }));
      return;
    }
    options.replace(mark(options.snapshot(), next.id, {
      status: outcome.ok ? "done" : "error",
      message: outcome.message,
    }));
    if (options.snapshot().items.some((item) => item.status === "queued")) {
      await options.delay(gapMs);
    }
  }
}
