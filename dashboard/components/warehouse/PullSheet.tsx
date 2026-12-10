"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatWhen } from "../../lib/time";
import type { PullView } from "../../lib/warehouse/pull-sheet";
import {
  acceptReads,
  drainQueue,
  emptyQueue,
  retryFailed,
  type ReadOutcome,
  type ScanQueue,
} from "../../lib/warehouse/scan-queue";
import { ScanField, type ScanFieldHandle } from "./ScanField";

type Mode = "sheet" | "errors" | "complete";

export default function PullSheet({
  orderId,
  kind,
  initial,
}: {
  orderId: string;
  kind: "pull" | "return";
  initial: PullView;
}) {
  const router = useRouter();
  const fieldRef = useRef<ScanFieldHandle>(null);
  const queueRef = useRef<ScanQueue>(emptyQueue());
  const runId = useRef(0);
  const pumping = useRef(false);
  const [queue, setQueue] = useState<ScanQueue>(emptyQueue());
  const [view, setView] = useState(initial);
  const [mode, setMode] = useState<Mode>("sheet");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const word = kind === "pull" ? "Pull" : "Return";
  const scanning = queue.items.some((item) => item.status === "queued" || item.status === "working");
  const failed = queue.items.some((item) => item.status === "error");
  const errorCount = view.errors.length + view.unmatched.length + view.adds.filter((add) => add.status === "failed").length;
  const listHref = kind === "return" ? "/warehouse?tab=returns" : "/warehouse";

  function publish(next: ScanQueue) {
    queueRef.current = next;
    setQueue(next);
  }

  async function post(body: Record<string, string>): Promise<PullView | null> {
    const response = await fetch(`/api/warehouse/jobs/${orderId}/sheet`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, ...body }),
    });
    const data = (await response.json().catch(() => ({}))) as {
      view?: PullView;
      error?: string;
      message?: string;
      transient?: boolean;
      effect?: string;
    };
    if (data.view) setView(data.view);
    if (data.transient || response.status === 429 || response.status >= 500) {
      setError(data.message || data.error || "Lasso is busy. Trying again.");
      return null;
    }
    if (!response.ok) throw new Error(data.error || data.message || "That did not save.");
    if (data.message) setNotice(data.message);
    if (data.effect === "error") setError(data.message || "That scan did not count.");
    else setError("");
    return data.view ?? null;
  }

  async function countCode(code: string): Promise<ReadOutcome> {
    try {
      const response = await fetch(`/api/warehouse/jobs/${orderId}/sheet`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, action: "scan", code }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        view?: PullView;
        error?: string;
        message?: string;
        transient?: boolean;
        effect?: string;
      };
      if (data.view) setView(data.view);
      if (data.transient || response.status === 429 || response.status >= 500) {
        return { ok: false, transient: true, message: data.message || data.error || "Lasso is busy. Trying again." };
      }
      if (!response.ok) return { ok: false, transient: false, message: data.error || "That scan did not count." };
      if (data.message) setNotice(data.message);
      if (data.effect === "error") {
        setError(data.message || "That scan did not count.");
        return { ok: false, transient: false, message: data.message || "That scan did not count." };
      }
      setError("");
      return { ok: true, transient: false, message: data.message || "Counted." };
    } catch (caught) {
      return { ok: false, transient: true, message: caught instanceof Error ? caught.message : "That scan did not count." };
    }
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
        process: countCode,
      });
    } finally {
      pumping.current = false;
      fieldRef.current?.focus();
    }
    if (runId.current === token && queueRef.current.items.some((item) => item.status === "queued")) void pump();
  }

  function onScan(raw: string) {
    if (view.status !== "active") return;
    const before = queueRef.current.duplicateCount;
    const next = acceptReads(queueRef.current, raw);
    publish(next);
    if (next.duplicateCount > before) setNotice("Already scanned.");
    fieldRef.current?.focus();
    void pump();
  }

  async function run(action: string, extra: Record<string, string> = {}) {
    setBusy(action);
    setError("");
    try {
      const next = await post({ action, ...extra });
      if (action === "complete" && next?.status === "complete") setMode("sheet");
      if (action === "pause" && next?.status === "paused") router.push(listHref);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="wh-stack">
      {view.status === "complete" ? (
        <p className="wh-banner ok" role="status">
          {word} complete{view.completedByName ? ` · ${view.completedByName}` : ""}
          {view.completedAt ? ` · ${formatWhen(new Date(view.completedAt))}` : ""}
        </p>
      ) : null}
      {notice ? <p className="wh-banner ok" role="status">{notice}</p> : null}
      {error ? <p className="wh-banner bad" role="alert">{error}</p> : null}
      {scanning ? <p className="wh-queue-count" role="status">Checking scans…</p> : null}

      {mode === "sheet" ? (
        <>
          {view.status === "active" ? (
            <form
              className="wh-stack"
              onSubmit={(event) => {
                event.preventDefault();
                fieldRef.current?.submit();
              }}
            >
              <label className="wh-field">
                Barcode or RFID
                <ScanField ref={fieldRef} name="scan" autoFocus aria-label="Barcode or RFID" onScan={onScan} />
              </label>
              <button className="wh-go" type="submit">Count scan</button>
            </form>
          ) : null}
          {view.duplicateCount > 0 ? (
            <p className="wh-started-note">{view.duplicateCount} already scanned. A serialized item counts once.</p>
          ) : null}
          <div className="wh-lines" aria-live="polite">
            {view.groups.length === 0 ? <p className="empty">No line items on this order.</p> : null}
            {view.groups.map((group) => (
              <section key={group.id}>
                <h2>{group.name}</h2>
                {group.lines.map((line) => (
                  <div className={line.remaining === 0 ? "wh-pull-line done" : "wh-pull-line"} key={line.key}>
                    <strong>{line.productName}</strong>
                    <span className="wh-pull-counts">
                      <span>Need <b>{line.needed}</b></span>
                      <span>Scanned <b>{line.scanned}</b></span>
                      <span>Left <b>{line.remaining}</b></span>
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>
          {view.unmatched.length > 0 ? (
            <section className="wh-lines" aria-label="Not on pull sheet">
              <h2>Not on pull sheet</h2>
              {view.unmatched.map((scan) => (
                <div className="wh-pull-line" key={scan.id}>
                  <strong>{scan.productName}</strong>
                  <p className="wh-queue-code">{scan.code}</p>
                  <button
                    className="wh-secondary"
                    type="button"
                    disabled={busy !== "" || scanning}
                    onClick={() => void run("approve", { scanId: scan.id })}
                  >
                    {busy === "approve" ? "Saving…" : "Add to order"}
                  </button>
                </div>
              ))}
            </section>
          ) : null}
          {view.adds.length > 0 ? (
            <section className="wh-lines" aria-label="Approved adds">
              <h2>Added from the floor</h2>
              {view.adds.map((add) => (
                <div className="wh-pull-line" key={add.id}>
                  <strong>{add.productName}</strong>
                  <p className="wh-queue-status">{add.message}</p>
                </div>
              ))}
            </section>
          ) : null}
          {failed ? (
            <button className="wh-secondary" type="button" onClick={() => { publish(retryFailed(queueRef.current)); void pump(); }}>
              Retry failed scans
            </button>
          ) : null}
        </>
      ) : null}

      {mode === "errors" ? (
        <section className="wh-lines" aria-label="Errors">
          <h2>Errors</h2>
          {errorCount === 0 ? <p className="empty">No lookup errors, unmatched scans, or failed adds.</p> : null}
          {view.errors.map((item) => (
            <div className="wh-pull-line" key={item.id}>
              <strong>{item.code}</strong>
              <p className="wh-queue-status">{item.message}</p>
            </div>
          ))}
          {view.unmatched.map((item) => (
            <div className="wh-pull-line" key={item.id}>
              <strong>{item.productName}</strong>
              <p className="wh-queue-status">{item.code} is not on the pull sheet.</p>
            </div>
          ))}
          {view.adds.filter((add) => add.status === "failed").map((add) => (
            <div className="wh-pull-line" key={add.id}>
              <strong>{add.productName}</strong>
              <p className="wh-queue-status">{add.message}</p>
            </div>
          ))}
          <button className="wh-secondary" type="button" onClick={() => setMode("sheet")}>Back to sheet</button>
        </section>
      ) : null}

      {mode === "complete" ? (
        <section className="wh-lines" aria-label="Complete">
          <h2>Before you finish</h2>
          {view.issues.length === 0 ? (
            <p className="wh-banner ok" role="status">Nothing is missing. You can finish this {kind}.</p>
          ) : (
            view.issues.map((issue) => (
              <form
                className="wh-pull-line"
                key={issue.key}
                onSubmit={(event) => {
                  event.preventDefault();
                  const note = String(new FormData(event.currentTarget).get("note") ?? "");
                  void run("override", { issueKey: issue.key, note });
                }}
              >
                <strong>{issue.label}</strong>
                <label className="wh-field">
                  Note, optional
                  <input name="note" maxLength={500} aria-label={`Note for ${issue.label}`} />
                </label>
                <button className="wh-secondary" type="submit" disabled={busy !== "" || scanning}>
                  Override
                </button>
              </form>
            ))
          )}
          {view.overrides.length > 0 ? (
            <div>
              {view.overrides.map((item) => (
                <p className="wh-started-note" key={item.issueKey}>
                  Overridden by {item.byName} · {formatWhen(new Date(item.at))}
                  {item.note ? ` · ${item.note}` : ""}
                </p>
              ))}
            </div>
          ) : null}
          <button className="wh-secondary" type="button" onClick={() => setMode("sheet")}>Save</button>
          <button className="wh-go" type="button" disabled={!view.canComplete || busy !== "" || scanning} onClick={() => void run("complete")}>
            {busy === "complete" ? "Saving…" : `Complete ${kind}`}
          </button>
        </section>
      ) : null}

      {mode === "sheet" && view.status !== "complete" ? (
        <div className="wh-sheet-actions">
          <button className="wh-secondary" type="button" disabled={busy !== "" || scanning} onClick={() => void run("pause")}>
            {busy === "pause" ? "Saving…" : "Pause"}
          </button>
          <button className="wh-secondary" type="button" onClick={() => setMode("errors")}>
            {errorCount > 0 ? `See errors (${errorCount})` : "See errors"}
          </button>
          <button className="wh-go" type="button" onClick={() => setMode("complete")}>Complete</button>
        </div>
      ) : null}
    </div>
  );
}
