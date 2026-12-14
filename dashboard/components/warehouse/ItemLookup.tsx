"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { isEpc } from "../../lib/warehouse/rfid";
import { normalizeRead, splitReads } from "../../lib/warehouse/scan-queue";
import { fetchAssetRead, type AssetItem } from "./asset-read";
import { ScanField, type ScanFieldHandle } from "./ScanField";
import { useScanFocus } from "./useScanFocus";

function firstCode(raw: string): string {
  const piece = splitReads(raw)[0] ?? "";
  return normalizeRead(piece);
}

export default function ItemLookup() {
  const fieldRef = useRef<ScanFieldHandle>(null);
  useScanFocus(fieldRef, { enabled: true });
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState<AssetItem | null>(null);
  const [message, setMessage] = useState("");

  async function onScan(raw: string) {
    const code = firstCode(raw);
    if (!code) return;
    setBusy(true);
    setItem(null);
    setMessage("");
    const result = await fetchAssetRead(code, true);
    setBusy(false);
    if (result.ok && !result.unknown) {
      setItem(result.item);
      setMessage(result.item.productName);
      return;
    }
    setMessage(result.ok ? "Not in Lasso." : result.message);
    fieldRef.current?.focus();
  }

  function again() {
    setItem(null);
    setMessage("");
    fieldRef.current?.focus();
  }

  return (
    <div className="wh-stack">
      <p className="wh-lead">Scan or type one tag or barcode. This does not change Lasso.</p>
      <form
        className="wh-stack"
        onSubmit={(event) => {
          event.preventDefault();
          fieldRef.current?.submit();
        }}
      >
        <label className="wh-field">
          Tag or barcode
          <ScanField ref={fieldRef} name="code" autoFocus aria-label="Tag or barcode" disabled={busy} onScan={(code) => void onScan(code)} />
        </label>
        <button className="wh-go" type="submit" disabled={busy}>{busy ? "Looking up…" : "Look up"}</button>
      </form>
      {message && !item ? <p className="wh-banner bad" role="status">{message}</p> : null}
      {item ? (
        <section className="wh-asset" aria-label="Item">
          <h2 className="wh-item-name">{item.productName}</h2>
          {item.productDetail ? <p>{item.productDetail}</p> : null}
          <p>Asset tag {item.assetTag || "Not set"}</p>
          <p>RFID {isEpc(item.serial) ? item.serial : "Not set"}</p>
          {!isEpc(item.serial) && item.serial ? <p>Serial {item.serial}</p> : null}
          <p>Status {item.status || "Not on this record"}</p>
          <p>Warehouse {item.warehouse || "Not on this record"}</p>
          {item.orders.length > 0 ? item.orders.map((order) => (
            <p key={`${order.when}-${order.label}`}>{order.when === "next" ? "Next" : "Current"}: {order.label}</p>
          )) : <p>Order not on this record</p>}
          <div className="wh-stack">
            <button className="wh-secondary" type="button" onClick={again}>Scan another</button>
            {item.listenCode || item.serial ? (
              <Link className="wh-go" href={`/warehouse/assets?mode=find&target=${encodeURIComponent(item.listenCode || item.serial)}`}>Find it</Link>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
