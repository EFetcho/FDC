"use client";

import { useRef, useState } from "react";
import {
  acceptReads,
  drainQueue,
  emptyQueue,
  outcomeFromLookup,
  retryFailed,
  type ScanQueue,
} from "../../lib/warehouse/scan-queue";
import { ScanField, type ScanFieldHandle } from "./ScanField";

const STATUS_LABEL = {
  queued: "Queued",
  working: "Working",
  done: "Done",
  error: "Error",
} as const;

async function lookupTag(code: string) {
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
  const queueRef = useRef<ScanQueue>(emptyQueue());
  const [queue, setQueue] = useState<ScanQueue>(emptyQueue());
  const runId = useRef(0);
  const pumping = useRef(false);

  function publish(next: ScanQueue) {
    queueRef.current = next;
    setQueue(next);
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
        process: lookupTag,
      });
    } finally {
      pumping.current = false;
    }
    if (runId.current === token && queueRef.current.items.some((item) => item.status === "queued")) {
      void pump();
    }
  }

  function onScan(raw: string) {
    publish(acceptReads(queueRef.current, raw));
    fieldRef.current?.focus();
    void pump();
  }

  function onClear() {
    runId.current += 1;
    publish(emptyQueue());
    fieldRef.current?.focus();
  }

  function onRetry() {
    publish(retryFailed(queueRef.current));
    fieldRef.current?.focus();
    void pump();
  }

  const failed = queue.items.some((item) => item.status === "error");

  return (
    <div className="wh-stack">
      <p className="wh-lead">
        Pull the trigger and keep scanning. Each tag is checked in Lasso one at a time. The box stays ready for the next read.
      </p>
      <form
        className="wh-stack"
        onSubmit={(event) => {
          event.preventDefault();
          fieldRef.current?.submit();
        }}
      >
        <label className="wh-field">
          RFID tags
          <ScanField ref={fieldRef} name="tags" autoFocus aria-label="RFID tags" onScan={onScan} />
        </label>
        <button className="wh-go" type="submit">Add tag</button>
      </form>
      <p className="wh-queue-count" role="status">
        <strong>{queue.items.length}</strong> {queue.items.length === 1 ? "tag" : "tags"}
        {queue.duplicateCount > 0 ? ` · ${queue.duplicateCount} ${queue.duplicateCount === 1 ? "duplicate" : "duplicates"} skipped` : ""}
      </p>
      <div className="wh-queue-actions">
        <button className="wh-secondary" type="button" onClick={onClear} disabled={queue.items.length === 0 && queue.duplicateCount === 0}>
          Clear
        </button>
        <button className="wh-secondary" type="button" onClick={onRetry} disabled={!failed}>
          Retry failed
        </button>
      </div>
      <div className="wh-queue-list">
        {queue.items.length === 0 ? <p className="quiet">No tags yet.</p> : null}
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
