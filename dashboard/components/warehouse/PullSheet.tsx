"use client";

import { useEffect, useRef, useState } from "react";
import { formatWhen } from "../../lib/time";
import { arrangePullGroups, pullTotals, type PullView } from "../../lib/warehouse/pull-sheet";
import { CountBadges } from "./CountBadges";
import {
  acceptReads,
  drainQueue,
  emptyQueue,
  retryFailed,
  type ReadOutcome,
  type ScanQueue,
} from "../../lib/warehouse/scan-queue";
import { ScanField, type ScanFieldHandle } from "./ScanField";
import { useScanFocus } from "./useScanFocus";

type Mode = "sheet" | "errors" | "complete";
type ResultTone = "idle" | "ok" | "bad" | "dup" | "warn";

type ArchwayState = {
  loaded: boolean;
  listening: boolean;
  readCount: number;
  other: boolean;
};

function sheetProgress(view: PullView): number {
  const scanned = view.groups.reduce((sum, group) => sum + group.lines.reduce((lineSum, line) => lineSum + line.scanned, 0), 0);
  return scanned + view.unmatched.length + view.errors.length + view.adds.length + view.overrides.length;
}

function cameThrough(count: number): string {
  return count === 1 ? "1 item came through." : `${count} items came through.`;
}

export default function PullSheet({
  orderId,
  kind,
  initial,
}: {
  orderId: string;
  kind: "pull" | "return";
  initial: PullView;
}) {
  const fieldRef = useRef<ScanFieldHandle>(null);
  const queueRef = useRef<ScanQueue>(emptyQueue());
  const runId = useRef(0);
  const pumping = useRef(false);
  const [queue, setQueue] = useState<ScanQueue>(emptyQueue());
  const [view, setView] = useState(initial);
  const [mode, setMode] = useState<Mode>("sheet");
  const [result, setResult] = useState<{ tone: ResultTone; text: string }>({ tone: "idle", text: "Ready to scan." });
  const [busy, setBusy] = useState("");
  const [showNothing, setShowNothing] = useState(false);
  const [archway, setArchway] = useState<ArchwayState>({ loaded: true, listening: false, readCount: 0, other: false });
  const viewRef = useRef(view);
  const archwayRef = useRef(archway);
  const holdView = useRef(false);
  viewRef.current = view;
  archwayRef.current = archway;
  useScanFocus(fieldRef, {
    enabled: view.status === "active",
    onBlockedScan: () => setResult({ tone: "warn", text: "Paused. Tap Resume to scan." }),
  });

  const word = kind === "pull" ? "Pull" : "Return";
  const scanning = queue.items.some((item) => item.status === "queued" || item.status === "working");
  holdView.current = busy !== "" || scanning;
  const failed = queue.items.some((item) => item.status === "error");
  const errorCount = view.errors.length + view.unmatched.length + view.adds.filter((add) => add.status === "failed").length;
  const lines = view.groups.flatMap((group) => group.lines);
  const totals = pullTotals(lines, {
    unmatched: view.unmatched.length,
    lookupErrors: view.errors.length,
    failedAdds: view.adds.filter((add) => add.status === "failed").length,
  });
  const arranged = arrangePullGroups(view.groups);

  useEffect(() => {
    let cancel = false;
    async function pullLatest() {
      try {
        const response = await fetch(`/api/warehouse/jobs/${orderId}/sheet?kind=${kind}`, { cache: "no-store" });
        if (cancel) return;
        if (!response.ok) {
          setArchway((current) => (current.loaded ? current : { ...current, loaded: true }));
          return;
        }
        const data = (await response.json()) as {
          view?: PullView;
          archway?: { listening?: boolean; readCount?: number; other?: unknown };
        };
        if (cancel) return;
        if (data.view && !holdView.current) {
          const incoming = data.view;
          const current = viewRef.current;
          if (incoming.status !== current.status || sheetProgress(incoming) >= sheetProgress(current)) {
            viewRef.current = incoming;
            setView(incoming);
          }
        }
        if (data.archway) {
          const next: ArchwayState = {
            loaded: true,
            listening: data.archway.listening === true,
            readCount: typeof data.archway.readCount === "number" ? data.archway.readCount : 0,
            other: Boolean(data.archway.other),
          };
          setArchway((current) =>
            current.loaded === next.loaded &&
            current.listening === next.listening &&
            current.readCount === next.readCount &&
            current.other === next.other
              ? current
              : next,
          );
        }
      } catch {
        if (!cancel) setArchway((current) => (current.loaded ? current : { ...current, loaded: true }));
      }
    }
    void pullLatest();
    if (!archway.listening) return () => { cancel = true; };
    const id = window.setInterval(() => { void pullLatest(); }, 1000);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [archway.listening, orderId, kind]);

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
    if (data.view) {
      viewRef.current = data.view;
      setView(data.view);
    }
    if (data.transient || response.status === 429 || response.status >= 500) {
      const message = data.message || data.error || "Lasso is busy. Trying again.";
      setResult({ tone: "bad", text: message });
      return null;
    }
    if (!response.ok) throw new Error(data.error || data.message || "That did not save.");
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
      if (data.view) {
        viewRef.current = data.view;
        setView(data.view);
      }
      const message = data.message || data.error || "That scan did not count.";
      if (data.transient || response.status === 429 || response.status >= 500) {
        setResult({ tone: "bad", text: message });
        return { ok: false, transient: true, message };
      }
      if (!response.ok) {
        setResult({ tone: "bad", text: message });
        return { ok: false, transient: false, message };
      }
      const tone: ResultTone = data.effect === "duplicate" ? "dup" : data.effect === "unmatched" ? "warn" : data.effect === "error" ? "bad" : "ok";
      setResult({ tone, text: data.message || (tone === "dup" ? "Already scanned." : tone === "warn" ? "Not on pull sheet." : "Counted.") });
      if (data.effect === "error") return { ok: false, transient: false, message };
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
    if (view.status !== "active") {
      setResult({ tone: "warn", text: "Paused. Tap Resume to scan." });
      return;
    }
    const before = queueRef.current.duplicateCount;
    const next = acceptReads(queueRef.current, raw);
    publish(next);
    if (next.duplicateCount > before) setResult({ tone: "dup", text: "Already scanned." });
    fieldRef.current?.focus();
    void pump();
  }

  async function setArchwayMode(action: "start" | "stop") {
    setBusy(action === "start" ? "archway-on" : "archway-off");
    try {
      const response = await fetch("/api/warehouse/archway/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, orderId, kind }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        replaced?: unknown;
        view?: PullView;
        archway?: { listening?: boolean; readCount?: number; other?: unknown };
      };
      if (!response.ok) throw new Error(data.error || "The archway did not change.");
      if (data.view) {
        viewRef.current = data.view;
        setView(data.view);
      }
      if (data.archway) {
        setArchway({
          loaded: true,
          listening: data.archway.listening === true,
          readCount: typeof data.archway.readCount === "number" ? data.archway.readCount : 0,
          other: Boolean(data.archway.other),
        });
      }
      if (action === "start") {
        setResult({ tone: "ok", text: data.replaced ? "Archway switched to this sheet." : "Archway is listening." });
      } else {
        setResult({ tone: "idle", text: "Archway is off." });
      }
    } catch (caught) {
      setResult({ tone: "bad", text: caught instanceof Error ? caught.message : "The archway did not change." });
    } finally {
      setBusy("");
    }
  }

  async function run(action: string, extra: Record<string, string> = {}) {
    setBusy(action);
    try {
      const next = await post({ action, ...extra });
      if (action === "pause" && next?.status === "paused") setResult({ tone: "warn", text: "Paused. Tap Resume to keep scanning." });
      if (action === "resume" && next?.status === "active") {
        setResult({ tone: "idle", text: "Ready to scan." });
        fieldRef.current?.focus();
      }
      if (action === "complete" && next?.status === "complete") {
        setResult({ tone: "ok", text: `${word} complete.` });
        setMode("sheet");
        if (archwayRef.current.listening) {
          try {
            await fetch("/api/warehouse/archway/session", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "stop", orderId, kind }),
            });
            setArchway({ loaded: true, listening: false, readCount: 0, other: false });
          } catch {
            // The sheet is already complete. Stop stays available if this did not land.
          }
        }
      }
    } catch (caught) {
      setResult({ tone: "bad", text: caught instanceof Error ? caught.message : "That did not save." });
    } finally {
      setBusy("");
    }
  }

  const shown = view.status === "complete" && result.tone === "idle"
    ? { tone: "ok" as const, text: `${word} complete${view.completedByName ? ` · ${view.completedByName}` : ""}${view.completedAt ? ` · ${formatWhen(new Date(view.completedAt))}` : ""}` }
    : result;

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
            Barcode or RFID
            <ScanField
              ref={fieldRef}
              name="scan"
              autoFocus={view.status === "active"}
              disabled={view.status !== "active"}
              aria-label="Barcode or RFID"
              onScan={onScan}
            />
          </label>
        </form>
        <p className={`wh-pin-result ${shown.tone}`} role="status">{shown.text}</p>
        <CountBadges
          items={[
            { label: "Need", value: totals.needed, always: true },
            { label: "Pulled", value: totals.pulled, always: true },
            { label: "Left", value: totals.left, always: true },
            { label: "Extra", value: totals.extra },
            { label: "Err", value: totals.errors },
          ]}
        />
      </div>

      {archway.loaded && (view.status !== "complete" || archway.listening) ? (
        <div className={archway.listening ? "wh-archway on" : "wh-archway"} role="status" aria-live="polite">
          <span className="wh-archway-dot" aria-hidden="true" />
          <p>
            {archway.listening && view.status === "paused"
              ? `Archway is listening, and this sheet is paused. Resume to keep counting. ${cameThrough(archway.readCount)}`
              : archway.listening
                ? archway.readCount === 0
                  ? "Archway is listening. Push the case through."
                  : `Archway is listening. ${cameThrough(archway.readCount)}`
                : archway.other
                  ? "Archway is running on another sheet. Start it here to switch over."
                  : view.status === "paused"
                    ? "Archway is off. Resume the sheet before starting it."
                    : "Archway is off."}
          </p>
          {archway.listening ? (
            <button className="wh-secondary" type="button" disabled={busy !== ""} onClick={() => void setArchwayMode("stop")}>
              {busy === "archway-off" ? "Stopping…" : "Stop archway"}
            </button>
          ) : (
            <button className="wh-go" type="button" disabled={busy !== "" || view.status !== "active"} onClick={() => void setArchwayMode("start")}>
              {busy === "archway-on" ? "Starting…" : "Start archway"}
            </button>
          )}
        </div>
      ) : null}

      {mode === "sheet" ? (
        <>
          {view.status !== "complete" ? (
            <div className="wh-scroll-actions">
              <button className="wh-secondary" type="button" disabled={view.status !== "active"} onClick={() => fieldRef.current?.submit()}>Count</button>
              {view.status === "paused" ? (
                <button className="wh-go" type="button" disabled={busy !== ""} onClick={() => void run("resume")}>
                  {busy === "resume" ? "…" : "Resume"}
                </button>
              ) : (
                <button className="wh-secondary" type="button" disabled={busy !== "" || scanning} onClick={() => void run("pause")}>
                  {busy === "pause" ? "…" : "Pause"}
                </button>
              )}
              <button className="wh-secondary" type="button" aria-label="See errors" onClick={() => setMode("errors")}>
                {errorCount > 0 ? `Err ${errorCount}` : "Errors"}
              </button>
              <button className="wh-go" type="button" disabled={view.status === "paused"} onClick={() => setMode("complete")}>Done</button>
            </div>
          ) : null}
          <div className="wh-lines" aria-live="polite">
            {arranged.active.length === 0 && arranged.nothing.length === 0 ? <p className="empty">No line items on this order.</p> : null}
            {arranged.active.map((group) => (
              <section key={group.id}>
                <h2>{group.name}</h2>
                {group.lines.map((line) => (
                  <div className={line.remaining === 0 ? "wh-pull-line done" : "wh-pull-line"} key={line.key}>
                    <strong>{line.productName}</strong>
                    <CountBadges
                      compact
                      items={[
                        { label: "Need", value: line.needed, always: true },
                        { label: "Pulled", value: Math.min(line.scanned, line.needed), always: true },
                        { label: "Left", value: line.remaining, always: true },
                      ]}
                    />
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
          {arranged.nothing.length > 0 ? (
            <section className="wh-lines" aria-label="Nothing needed">
              <button className="wh-nothing" type="button" aria-expanded={showNothing} onClick={() => setShowNothing((open) => !open)}>
                Nothing needed ({arranged.nothing.length})
              </button>
              {showNothing ? arranged.nothing.map((item) => (
                <div className="wh-pull-line done" key={item.line.key}>
                  <strong>{item.line.productName}</strong>
                  <p className="wh-line-meta">{item.groupName} · Need 0</p>
                </div>
              )) : null}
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
          <button className="wh-go" type="button" disabled={!view.canComplete || busy !== "" || scanning || view.status !== "active"} onClick={() => void run("complete")}>
            {busy === "complete" ? "Saving…" : `Complete ${kind}`}
          </button>
        </section>
      ) : null}
    </div>
  );
}
