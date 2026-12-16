"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { isEpc } from "../../lib/warehouse/rfid";
import { normalizeRead, splitReads } from "../../lib/warehouse/scan-queue";
import { fetchItemLookup, type AssetItem, type LookupCard } from "./asset-read";
import { ScanField, type ScanFieldHandle } from "./ScanField";
import { useScanFocus } from "./useScanFocus";

function firstCode(raw: string): string {
  const piece = splitReads(raw)[0] ?? "";
  return normalizeRead(piece);
}

function ItemBody({ item, matched }: { item: AssetItem; matched: string }) {
  return (
    <>
      <h2 className="wh-item-name">{item.productName}</h2>
      {item.productDetail ? <p>{item.productDetail}</p> : null}
      <p>{matched}</p>
      <p>Asset tag {item.assetTag || "Not set"}</p>
      <p>RFID {isEpc(item.serial) ? item.serial : "Not set"}</p>
      {!isEpc(item.serial) && item.serial ? <p>Serial {item.serial}</p> : null}
      <p>Status {item.status || "Not on this record"}</p>
      <p>Warehouse {item.warehouse || "Not on this record"}</p>
      {item.orders.length > 0 ? item.orders.map((order) => (
        <p key={`${order.when}-${order.label}`}>{order.when === "next" ? "Next" : "Current"}: {order.label}</p>
      )) : <p>Order not on this record</p>}
    </>
  );
}

export default function ItemLookup() {
  const fieldRef = useRef<ScanFieldHandle>(null);
  useScanFocus(fieldRef, { enabled: true });
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<LookupCard[]>([]);
  const [total, setTotal] = useState(0);
  const [picked, setPicked] = useState<LookupCard | null>(null);
  const [message, setMessage] = useState("");

  async function onScan(raw: string) {
    const code = firstCode(raw);
    if (!code) return;
    setBusy(true);
    setPicked(null);
    setMatches([]);
    setTotal(0);
    setMessage("");
    const result = await fetchItemLookup(code);
    setBusy(false);
    if (!result.ok) {
      setMessage(result.message);
      fieldRef.current?.focus();
      return;
    }
    if (result.unknown) {
      setMessage(result.message);
      fieldRef.current?.focus();
      return;
    }
    if (result.matches.length === 0) {
      setMessage("Nothing matches that code.");
      fieldRef.current?.focus();
      return;
    }
    setMatches(result.matches);
    setTotal(result.total);
    if (result.matches.length === 1) setPicked(result.matches[0] ?? null);
  }

  function again() {
    setPicked(null);
    setMatches([]);
    setTotal(0);
    setMessage("");
    fieldRef.current?.focus();
  }

  const listed = matches.length > 1 && !picked;

  return (
    <div className="wh-stack">
      <p className="wh-lead">Scan or type a barcode, RFID tag, or asset tag / old barcode. This does not change Lasso.</p>
      <form
        className="wh-stack"
        onSubmit={(event) => {
          event.preventDefault();
          fieldRef.current?.submit();
        }}
      >
        <label className="wh-field">
          Barcode, RFID, or asset tag
          <ScanField
            ref={fieldRef}
            name="code"
            autoFocus
            aria-label="Barcode, RFID, or asset tag"
            disabled={busy}
            onScan={(code) => void onScan(code)}
          />
        </label>
        <button className="wh-go" type="submit" disabled={busy}>{busy ? "Looking up…" : "Look up"}</button>
      </form>
      {message && !picked && !listed ? <p className="wh-banner bad" role="status">{message}</p> : null}
      {listed ? (
        <section className="wh-stack" aria-label="Matching items">
          <p className="wh-aside" role="status">
            {matches.length === total
              ? `${matches.length} items match. Tap one.`
              : `Showing ${matches.length} of ${total} matches. Type more of the code to narrow this.`}
          </p>
          <ul className="wh-picks">
            {matches.map((match) => (
              <li key={match.item.id || match.item.serial}>
                <button className="wh-pick" type="button" onClick={() => setPicked(match)}>
                  <span className="wh-pick-name">{match.item.productName}</span>
                  <span className="wh-pick-line">{match.matched}</span>
                  <span className="wh-pick-line">Asset tag {match.item.assetTag || "Not set"}</span>
                  <span className="wh-pick-line">RFID {isEpc(match.item.serial) ? match.item.serial : "Not set"}</span>
                  {!isEpc(match.item.serial) && match.item.serial ? <span className="wh-pick-line">Serial {match.item.serial}</span> : null}
                  <span className="wh-pick-line">Status {match.item.status || "Not on this record"}</span>
                  <span className="wh-pick-line">Warehouse {match.item.warehouse || "Not on this record"}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {picked ? (
        <section className="wh-asset" aria-label="Item">
          <ItemBody item={picked.item} matched={picked.matched} />
          <div className="wh-stack">
            {matches.length > 1 ? (
              <button className="wh-secondary" type="button" onClick={() => setPicked(null)}>Other matches</button>
            ) : null}
            <button className="wh-secondary" type="button" onClick={again}>Scan another</button>
            {picked.item.listenCode || picked.item.serial ? (
              <Link className="wh-go" href={`/warehouse/assets?mode=find&target=${encodeURIComponent(picked.item.listenCode || picked.item.serial)}`}>Find it</Link>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
