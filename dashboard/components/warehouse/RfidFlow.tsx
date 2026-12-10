"use client";

import { useEffect, useRef, useState } from "react";
import type { RfidChange } from "../../lib/warehouse/changelog";
import BulkScan from "./BulkScan";
import { ScanField, type ScanFieldHandle } from "./ScanField";

type Tone = "ok" | "bad" | "dup" | "warn";

type AssetHit = {
  id: string;
  productName: string;
  productDetail: string;
  productId: string;
  unresolved: boolean;
  serial: string;
  status: string;
  existingStencil: string | null;
  proposedStencil: string;
  adjusted: "empty" | "kept" | "prepended";
  unchecked: boolean;
  stencilSource: "api" | "seed" | "unknown";
};

type Payload = { method: "PATCH"; url: string; body: Record<string, string> };

function buzz(tone: Tone) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  if (tone === "ok") navigator.vibrate([30, 40, 30]);
  else if (tone === "dup") navigator.vibrate([180, 60, 180]);
  else navigator.vibrate([80, 50, 80, 50, 160]);
}

function planNote(asset: AssetHit): string {
  if (asset.unchecked) {
    return "Existing Stencil text can't be checked. It isn't in the nickname list, and Lasso didn't return Stencil. The new Stencil will be only the barcode. If this asset has a nickname, it may be replaced. Spot-check it in Lasso.";
  }
  if (asset.adjusted === "empty") return "Stencil is empty, so the new value is the barcode.";
  if (asset.adjusted === "kept") return "Stencil already starts with this barcode, so it stays as is.";
  const via = asset.stencilSource === "seed" ? "the nickname list" : "Lasso";
  return `The barcode is added in front of the stencil text from ${via}.`;
}

async function postJson(url: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok && !data.message && !data.error) throw new Error("That did not finish.");
  return data;
}

export default function RfidFlow({
  writesEnabled,
  apiBase,
  stencilField,
  serialField,
  initialChanges,
}: {
  writesEnabled: boolean;
  apiBase: string;
  stencilField: string;
  serialField: string;
  initialChanges: RfidChange[];
}) {
  const barcodeRef = useRef<ScanFieldHandle>(null);
  const tagRef = useRef<ScanFieldHandle>(null);
  const [phase, setPhase] = useState<"barcode" | "tag" | "confirm">("barcode");
  const [banner, setBanner] = useState<{ tone: Tone; text: string } | null>(null);
  const [asset, setAsset] = useState<AssetHit | null>(null);
  const [epc, setEpc] = useState("");
  const [payload, setPayload] = useState<Payload | null>(null);
  const [busy, setBusy] = useState(false);
  const [changes, setChanges] = useState(initialChanges);
  const [mode, setMode] = useState<"one" | "bulk">("one");

  useEffect(() => {
    if (busy) return;
    if (phase === "barcode") barcodeRef.current?.focus();
    if (phase === "tag") tagRef.current?.focus();
  }, [phase, busy]);

  function show(tone: Tone, text: string) {
    setBanner({ tone, text });
    buzz(tone);
  }

  async function refreshChanges() {
    const response = await fetch("/api/warehouse/rfid/changelog", { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as { changes?: RfidChange[] };
    if (Array.isArray(data.changes)) setChanges(data.changes.slice(0, 8));
  }

  async function onBarcode(code: string) {
    setBusy(true);
    setAsset(null);
    setPayload(null);
    try {
      const data = await postJson("/api/warehouse/rfid/lookup", { code });
      if (data.ok !== true) {
        const tone = data.tone === "duplicate" ? "dup" : "bad";
        show(tone, String(data.message || data.error || "That barcode didn't match."));
        barcodeRef.current?.focus();
        return;
      }
      const row = (data.asset ?? {}) as Partial<AssetHit>;
      const next: AssetHit = {
        id: String(row.id || ""),
        productName: String(row.productName || "Unknown item"),
        productDetail: String(row.productDetail || ""),
        productId: String(row.productId || ""),
        unresolved: Boolean(row.unresolved),
        serial: String(row.serial || ""),
        status: String(row.status || ""),
        existingStencil: data.existingStencil == null ? null : String(data.existingStencil),
        proposedStencil: String(data.proposedStencil || ""),
        adjusted: (data.adjusted as AssetHit["adjusted"]) || "empty",
        unchecked: Boolean(data.unchecked),
        stencilSource: (data.stencilSource as AssetHit["stencilSource"]) || "unknown",
      };
      setAsset(next);
      setBanner(null);
      setPhase("tag");
    } catch (error) {
      show("bad", error instanceof Error ? error.message : "Lookup failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onTag(code: string) {
    if (!asset) return;
    setBusy(true);
    try {
      const data = await postJson("/api/warehouse/rfid/tag", { epc: code, assetId: asset.id });
      if (data.ok !== true) {
        const tone = data.tone === "duplicate" ? "dup" : "bad";
        show(tone, String(data.message || data.error || "That tag can't be used."));
        tagRef.current?.focus();
        return;
      }
      const nextEpc = String(data.epc || code).toUpperCase();
      setEpc(nextEpc);
      setPayload({
        method: "PATCH",
        url: `${apiBase}/serialized_items/${encodeURIComponent(asset.id)}`,
        body: { [stencilField]: asset.proposedStencil, [serialField]: nextEpc },
      });
      setBanner(null);
      setPhase("confirm");
    } catch (error) {
      show("bad", error instanceof Error ? error.message : "That tag check failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onApply() {
    if (!asset) return;
    setBusy(true);
    try {
      const data = await postJson("/api/warehouse/rfid/apply", { assetId: asset.id, barcode: asset.serial, epc });
      if (data.payload && typeof data.payload === "object") setPayload(data.payload as Payload);
      if (data.ok !== true) {
        show("bad", String(data.message || data.error || "The conversion did not finish."));
        await refreshChanges();
        return;
      }
      const text = data.dryRun
        ? String(data.message || "Dry run. Nothing was sent to Lasso.")
        : `${String(data.message || "Converted.")} Stencil can't be checked from here. Spot-check it in Lasso. Peel off the old barcode label.`;
      show("ok", text);
      setChanges((current) => [
        {
          id: String(data.changeId || Date.now()),
          at: new Date().toISOString(),
          actorEmail: "",
          actorName: "You",
          assetId: asset.id,
          productName: asset.productName,
          action: "convert" as const,
          dryRun: Boolean(data.dryRun),
          lassoWrite: !data.dryRun,
          serialConfirmed: data.serialConfirmed === true ? true : data.serialConfirmed === false ? false : null,
          stencilKnown: !asset.unchecked,
          stencilSource: asset.stencilSource,
          before: { assetSerialCode: asset.serial, stencil: asset.existingStencil },
          after: { assetSerialCode: epc, stencil: asset.proposedStencil },
          payload: (data.payload as Payload) || payload!,
        },
        ...current,
      ].slice(0, 8));
      setAsset(null);
      setEpc("");
      setPhase("barcode");
      void refreshChanges();
    } catch (error) {
      show("bad", error instanceof Error ? error.message : "The conversion did not finish.");
    } finally {
      setBusy(false);
    }
  }

  async function onUndo(id: string) {
    setBusy(true);
    try {
      const data = await postJson("/api/warehouse/rfid/undo", { id });
      if (data.ok !== true) {
        show("bad", String(data.message || data.error || "Undo did not finish."));
        if (data.payload) setPayload(data.payload as Payload);
      } else {
        show("ok", String(data.message || "Undone."));
        if (data.payload) setPayload(data.payload as Payload);
      }
      await refreshChanges();
    } catch (error) {
      show("bad", error instanceof Error ? error.message : "Undo did not finish.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wh-stack">
      <div className="wh-tabs" role="tablist" aria-label="RFID mode">
        <button type="button" aria-current={mode === "one" ? "page" : undefined} onClick={() => setMode("one")}>One asset</button>
        <button type="button" aria-current={mode === "bulk" ? "page" : undefined} onClick={() => setMode("bulk")}>Bulk read</button>
      </div>
      {mode === "bulk" ? <BulkScan /> : null}
      {mode === "one" ? (
      <>
      <p className="wh-lead">One asset at a time. Scan the barcode, then the new RFID tag. A scan submits on its own. Typing still needs Enter.</p>
      {banner ? (
        <p className={`wh-banner ${banner.tone}`} role="status">{banner.text}</p>
      ) : null}
      {phase === "barcode" ? (
        <form
          className="wh-stack"
          onSubmit={(event) => {
            event.preventDefault();
            barcodeRef.current?.submit();
          }}
        >
          <label className="wh-field">
            Barcode
            <ScanField ref={barcodeRef} name="code" autoFocus aria-label="Barcode" disabled={busy} onScan={(code) => void onBarcode(code)} />
          </label>
          <button className="wh-go" type="submit" disabled={busy}>{busy ? "Looking up…" : "Look up barcode"}</button>
        </form>
      ) : null}
      {asset && phase !== "barcode" ? (
        <section className="wh-asset" aria-label="Asset">
          <h2 className="wh-item-name">{asset.productName}</h2>
          {asset.productDetail ? <p>{asset.productDetail}</p> : null}
          <p className="wh-item-barcode">Barcode {asset.serial}</p>
          {asset.existingStencil ? <p className="wh-item-nick">Nickname {asset.existingStencil}</p> : null}
          <p>Status {asset.status}</p>
          {phase === "confirm" ? <p>Stencil will be {asset.proposedStencil}</p> : null}
          <p className={asset.unchecked ? "wh-banner warn" : "quiet"}>{planNote(asset)}</p>
        </section>
      ) : null}
      {phase === "tag" && asset ? (
        <form
          className="wh-stack"
          onSubmit={(event) => {
            event.preventDefault();
            tagRef.current?.submit();
          }}
        >
          <label className="wh-field">
            New RFID tag
            <ScanField ref={tagRef} name="epc" autoFocus aria-label="RFID tag" disabled={busy} onScan={(code) => void onTag(code)} />
          </label>
          <button className="wh-go" type="submit" disabled={busy}>{busy ? "Checking…" : "Check tag"}</button>
          <button className="wh-secondary" type="button" onClick={() => { setPhase("barcode"); setAsset(null); }}>Back</button>
        </form>
      ) : null}
      {phase === "confirm" && asset && payload ? (
        <section className="wh-confirm" aria-label="Confirm conversion">
          <dl>
            <dt>Old barcode to Stencil</dt>
            <dd>{asset.proposedStencil}</dd>
            <dt>New tag to asset serial code</dt>
            <dd>{epc}</dd>
          </dl>
          <p className="quiet">One update sets both fields together. The serial is not cleared first.</p>
          <pre className="wh-payload">{JSON.stringify(payload, null, 2)}</pre>
          <div className="wh-stack">
            <button className="wh-go" type="button" disabled={busy} onClick={() => void onApply()}>
              {busy ? "Working…" : writesEnabled ? "Write both fields to Lasso" : "Dry run — don't send"}
            </button>
            <button className="wh-secondary" type="button" onClick={() => setPhase("tag")}>Back</button>
          </div>
        </section>
      ) : null}
      {payload && phase === "barcode" ? <pre className="wh-payload">{JSON.stringify(payload, null, 2)}</pre> : null}
      <section>
        <h2>Recent changes</h2>
        {changes.length === 0 ? <p className="quiet">No conversions yet.</p> : null}
        {changes.map((change) => (
          <article className="wh-change" key={change.id}>
            <strong className="wh-change-name">{change.productName || "Unknown item"}</strong>
            <p>{change.before.assetSerialCode} → {change.after.assetSerialCode}</p>
            <p className="quiet">{change.actorName} · {change.dryRun ? "Dry run" : "Sent to Lasso"}{change.undone ? " · Undone" : ""}</p>
            {change.action === "convert" && !change.undone ? (
              <button className="wh-secondary" type="button" disabled={busy} onClick={() => void onUndo(change.id)}>Undo</button>
            ) : null}
          </article>
        ))}
      </section>
      </>
      ) : null}
    </div>
  );
}
