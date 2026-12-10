"use client";

import { useRef, useState } from "react";
import {
  acceptReads,
  drainQueue,
  emptyQueue,
  outcomeFromLookup,
  retryFailed,
  type ReadOutcome,
  type ScanQueue,
} from "../../lib/warehouse/scan-queue";
import { CountBadges } from "./CountBadges";
import { ScanField, type ScanFieldHandle } from "./ScanField";
import { useScanFocus } from "./useScanFocus";

const STATUS_LABEL = {
  queued: "Queued",
  working: "Working",
  done: "Done",
  error: "Error",
} as const;

type ResultTone = "idle" | "ok" | "bad" | "dup";

async function lookupTag(code: string): Promise<ReadOutcome> {
  let response: Response;
  try {
    response = await fetch("/api/warehouse/rfid/lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
  } catch (error) {
    return {
      ok: false,
      transient: true,
      message: error instanceof Error ? error.message : "That read did not finish.",
    };
  }
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
    asset?: { productName?: string };
  };
  return outcomeFromLookup(response.status, body, code);
}

export default function BulkScan() {
  const fieldRef = useRef<ScanFieldHandle>(null);
  useScanFocus(fieldRef, { enabled: true });
  const queueRef = useRef<ScanQueue>(emptyQueue());
  const [queue, setQueue] = useState<ScanQueue>(emptyQueue());
  const [last, setLast] = useState<{ tone: ResultTone; text: string }>({ tone: "idle", text: "Ready to scan." });
  const runId = useRef(0);
  const pumping = useRef(false);

  function publish(next: ScanQueue) {
    queueRef.current = next;
    setQueue(next);
  }

  async function readTag(code: string): Promise<ReadOutcome> {
    const outcome = await lookupTag(code);
    if (outcome.ok) setLast({ tone: "ok", text: outcome.message });
    else if (!outcome.transient) setLast({ tone: "bad", text: outcome.message });
    return outcome;
  }

  async function pump() {
    if (pumping.current) return;
    pumping.current = true;
    const token = runId.current;
    try {
      await drainQueue({
        snapshot: () => queueRef.current,
        replace: publish,
        stopped: () => runId.current !== token,
        delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        process: readTag,
      });
    } finally {
      pumping.current = false;
      fieldRef.current?.focus();
    }
    if (runId.current === token && queueRef.current.items.some((item) => item.status === "queued")) {
      void pump();
    }
  }

  function onScan(raw: string) {
    const before = queueRef.current.duplicateCount;
    const next = acceptReads(queueRef.current, raw);
    publish(next);
    if (next.duplicateCount > before) setLast({ tone: "dup", text: "Already scanned." });
    fieldRef.current?.focus();
    void pump();
  }

  function onClear() {
    runId.current += 1;
    publish(emptyQueue());
    setLast({ tone: "idle", text: "Ready to scan." });
    fieldRef.current?.focus();
  }

  function onRetry() {
    publish(retryFailed(queueRef.current));
    fieldRef.current?.focus();
    void pump();
  }

  const failed = queue.items.filter((item) => item.status === "error").length;
  const finished = queue.items.filter((item) => item.status === "done" || item.status === "error").length;

  return (
    <div className="wh-scan-screen">
      <div className="wh-pin">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            fieldRef.current?.submit();
          }}
        >
          <label className="wh-field">
            RFID tag
            <ScanField ref={fieldRef} name="tags" autoFocus aria-label="RFID tag" onScan={onScan} />
          </label>
        </form>
        <p className={`wh-pin-result ${last.tone}`} role="status">{last.text}</p>
        <CountBadges
          items={[
            { label: "Tags", value: queue.items.length, always: true },
            { label: "Pulled", value: finished, always: true },
            { label: "Left", value: Math.max(0, queue.items.length - finished), always: true },
            { label: "Err", value: failed },
            { label: "Dupes", value: queue.duplicateCount },
          ]}
        />
      </div>
      <div className="wh-scroll-actions wh-scroll-actions-two">
        <button className="wh-secondary" type="button" onClick={() => fieldRef.current?.submit()}>Add</button>
        <button className="wh-secondary" type="button" onClick={onClear} disabled={queue.items.length === 0 && queue.duplicateCount === 0}>Clear</button>
      </div>
      <div className="wh-queue-list">
        {failed > 0 ? (
          <button className="wh-secondary" type="button" onClick={onRetry}>Retry failed</button>
        ) : null}
        {queue.items.length === 0 ? <p className="quiet">No tags yet. The list scrolls under the scan box.</p> : null}
        {queue.items.map((item) => (
          <article className={`wh-queue-row ${item.status}`} key={item.id}>
            <p className="wh-queue-code">{item.code}</p>
            <p className="wh-queue-status">{STATUS_LABEL[item.status]}{item.message ? ` · ${item.message}` : ""}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
