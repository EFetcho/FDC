"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { displayStatus, groupIdentifyReads, type IdentifyRead } from "../../lib/warehouse/identify";
import {
  acceptReads,
  drainQueue,
  emptyQueue,
  retryFailed,
  type ReadOutcome,
  type ScanQueue,
  type TagRead,
} from "../../lib/warehouse/scan-queue";
import { fetchAssetRead } from "./asset-read";
import ChangeTask from "./ChangeTask";
import { CountBadges } from "./CountBadges";
import RfPower from "./RfPower";
import { ScanField, type ScanFieldHandle } from "./ScanField";
import { useScanFocus } from "./useScanFocus";

type ResultTone = "idle" | "ok" | "bad" | "dup" | "warn";

type Detail =
  | { kind: "known"; productName: string; assetTag: string; status: string }
  | { kind: "unknown" };

async function lookupTag(code: string): Promise<{ outcome: ReadOutcome; detail: Detail | null }> {
  const result = await fetchAssetRead(code, false);
  if (result.ok && result.unknown) {
    return { outcome: { ok: true, transient: false, message: "Not in Lasso" }, detail: { kind: "unknown" } };
  }
  if (result.ok) {
    return {
      outcome: { ok: true, transient: false, message: result.item.productName || "Found in Lasso" },
      detail: {
        kind: "known",
        productName: result.item.productName || "Unknown item",
        assetTag: result.item.assetTag,
        status: result.item.status,
      },
    };
  }
  return { outcome: { ok: false, transient: result.transient, message: result.message }, detail: null };
}

function toReads(items: TagRead[], details: Record<string, Detail>): IdentifyRead[] {
  return items.map((item) => {
    if (item.status === "queued" || item.status === "working") return { code: item.code, kind: "pending" };
    if (item.status === "error") return { code: item.code, kind: "error", message: item.message };
    const detail = details[item.code];
    if (detail?.kind === "unknown") return { code: item.code, kind: "unknown" };
    return {
      code: item.code,
      kind: "known",
      productName: detail?.kind === "known" ? detail.productName : item.message,
      assetTag: detail?.kind === "known" ? detail.assetTag : "",
      status: detail?.kind === "known" ? detail.status : "",
    };
  });
}

export default function IdentifyScan({ profile }: { profile: string }) {
  const fieldRef = useRef<ScanFieldHandle>(null);
  useScanFocus(fieldRef, { enabled: true });
  const queueRef = useRef<ScanQueue>(emptyQueue());
  const detailsRef = useRef<Record<string, Detail>>({});
  const [queue, setQueue] = useState<ScanQueue>(emptyQueue());
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const [last, setLast] = useState<{ tone: ResultTone; text: string }>({ tone: "idle", text: "Pull the trigger at a case." });
  const runId = useRef(0);
  const pumping = useRef(false);

  function publish(next: ScanQueue) {
    queueRef.current = next;
    setQueue(next);
    setDetails({ ...detailsRef.current });
  }

  async function readTag(code: string): Promise<ReadOutcome> {
    const result = await lookupTag(code);
    if (result.detail) detailsRef.current = { ...detailsRef.current, [code]: result.detail };
    else {
      const next = { ...detailsRef.current };
      delete next[code];
      detailsRef.current = next;
    }
    if (result.outcome.ok && result.detail?.kind === "unknown") setLast({ tone: "warn", text: "Not in Lasso" });
    else if (result.outcome.ok) setLast({ tone: "ok", text: result.outcome.message });
    else if (!result.outcome.transient) setLast({ tone: "bad", text: result.outcome.message });
    return result.outcome;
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
    detailsRef.current = {};
    publish(emptyQueue());
    setLast({ tone: "idle", text: "Pull the trigger at a case." });
    fieldRef.current?.focus();
  }

  function onRetry() {
    publish(retryFailed(queueRef.current));
    fieldRef.current?.focus();
    void pump();
  }

  const summary = groupIdentifyReads(toReads(queue.items, details));

  return (
    <div className="wh-scan-screen">
      <ChangeTask />
      <RfPower profile={profile} />
      <p className="wh-rf-note">Low only reads what is close, so the next case does not get counted.</p>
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
            { label: "Total", value: summary.total, always: true },
            { label: "Unknown", value: summary.unknownCount, always: true },
            { label: "Errors", value: summary.errorCount, always: true },
            { label: "Left", value: summary.pendingCount },
            { label: "Dupes", value: queue.duplicateCount },
          ]}
        />
      </div>
      <div className="wh-scroll-actions wh-scroll-actions-two">
        <button className="wh-secondary" type="button" onClick={() => fieldRef.current?.submit()}>Add tag</button>
        <button className="wh-secondary" type="button" onClick={onClear} disabled={queue.items.length === 0 && queue.duplicateCount === 0}>Clear</button>
      </div>
      <div className="wh-id-groups">
        {summary.groups.length === 0 && queue.items.length === 0 ? (
          <p className="quiet">No tags yet. Pull the trigger at one case.</p>
        ) : null}
        {summary.groups.map((group) => (
          <details className="wh-id-group" key={group.productName}>
            <summary>{group.label}</summary>
            {group.assets.map((asset) => {
              const status = displayStatus(asset.status);
              return (
                <div className="wh-id-asset" key={asset.code}>
                  <p className="wh-queue-code">{asset.assetTag || asset.code}</p>
                  {asset.assetTag ? <p className="wh-queue-status">{asset.code}</p> : null}
                  {status ? <p className="wh-queue-status">{status}</p> : null}
                  <Link className="wh-secondary" href={`/warehouse/assets?mode=find&target=${encodeURIComponent(asset.code)}`}>Find</Link>
                </div>
              );
            })}
          </details>
        ))}
        {summary.unknown.length > 0 ? (
          <section className="wh-id-group" aria-label="Not in Lasso">
            <h2>Not in Lasso</h2>
            {summary.unknown.map((tag) => (
              <p className="wh-queue-code" key={tag.code}>{tag.code}</p>
            ))}
          </section>
        ) : null}
        {summary.errors.length > 0 ? (
          <section className="wh-id-group" aria-label="Errors">
            <h2>Did not finish</h2>
            <button className="wh-secondary" type="button" onClick={onRetry}>Retry failed</button>
            {summary.errors.map((tag) => (
              <article className="wh-id-asset" key={tag.code}>
                <p className="wh-queue-code">{tag.code}</p>
                {tag.message ? <p className="wh-queue-status">{tag.message}</p> : null}
              </article>
            ))}
          </section>
        ) : null}
      </div>
    </div>
  );
}
