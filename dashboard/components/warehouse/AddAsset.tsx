"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  assetTagError,
  duplicateAssetTag,
  duplicateTagWarning,
  filterProductsByName,
  isAssetEpc,
  normalizeAssetEpc,
  parsePurchasePrice,
  untrackedLine,
  type AssetProduct,
} from "../../lib/warehouse/asset-fields";
import { ScanField, type ScanFieldHandle } from "./ScanField";

type StockState = "idle" | "loading" | "ready" | "error";

type Success = { id: string; message: string; demo: boolean };

function buzz(ok: boolean) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  navigator.vibrate(ok ? [30, 40, 30] : [80, 50, 80, 50, 160]);
}

async function readJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message = typeof data.error === "string" ? data.error : "That did not finish.";
    throw new Error(message);
  }
  return data;
}

function asProducts(data: Record<string, unknown>): AssetProduct[] {
  if (!Array.isArray(data.products)) return [];
  return data.products.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const id = (row as { id?: unknown }).id;
    const name = (row as { name?: unknown }).name;
    if (typeof id !== "string" || typeof name !== "string" || !id || !name) return [];
    return [{ id, name }];
  });
}

export default function AddAsset({ today }: { today: string }) {
  const scanRef = useRef<ScanFieldHandle>(null);
  const tagRef = useRef<HTMLInputElement>(null);
  const [products, setProducts] = useState<AssetProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [product, setProduct] = useState<AssetProduct | null>(null);
  const [serials, setSerials] = useState<string[]>([]);
  const [units, setUnits] = useState(0);
  const [stockState, setStockState] = useState<StockState>("idle");
  const [epc, setEpc] = useState("");
  const [tag, setTag] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(today);
  const [price, setPrice] = useState("");
  const [banner, setBanner] = useState<{ tone: "ok" | "bad" | "warn"; text: string } | null>(null);
  const [success, setSuccess] = useState<Success | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancel = false;
    void (async () => {
      try {
        const data = await readJson("/api/warehouse/assets/products");
        if (!cancel) setProducts(asProducts(data));
      } catch (error) {
        if (!cancel) setLoadError(error instanceof Error ? error.message : "The item list didn't load.");
      } finally {
        if (!cancel) setLoading(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!product) return;
    let cancel = false;
    setStockState("loading");
    setSerials([]);
    setUnits(0);
    void (async () => {
      try {
        const data = await readJson(`/api/warehouse/assets/products/${encodeURIComponent(product.id)}`);
        if (cancel) return;
        const listed = Array.isArray(data.manufacturerSerials)
          ? data.manufacturerSerials.filter((item): item is string => typeof item === "string")
          : [];
        const count = typeof data.unserializedUnits === "number" ? data.unserializedUnits : 0;
        setSerials(listed);
        setUnits(count);
        setStockState("ready");
      } catch {
        if (!cancel) setStockState("error");
      }
    })();
    return () => {
      cancel = true;
    };
  }, [product]);

  useEffect(() => {
    if (product) scanRef.current?.focus();
  }, [product]);

  const matches = filterProductsByName(products, query);
  const tagTaken = stockState === "ready" && duplicateAssetTag(serials, tag);
  const untracked = stockState === "ready" ? untrackedLine(units) : null;
  let priceError = "";
  if (price.trim()) {
    try {
      parsePurchasePrice(price);
    } catch (error) {
      priceError = error instanceof Error ? error.message : "Check the purchase price.";
    }
  }
  const canSubmit = Boolean(
    product &&
      isAssetEpc(epc) &&
      !assetTagError(tag) &&
      purchaseDate &&
      !priceError &&
      stockState !== "loading" &&
      !busy,
  );

  function pick(next: AssetProduct) {
    setProduct(next);
    setEpc("");
    setTag("");
    setSuccess(null);
    setBanner(null);
  }

  function onScan(code: string) {
    const next = normalizeAssetEpc(code);
    setSuccess(null);
    if (!isAssetEpc(next)) {
      setEpc("");
      setBanner({ tone: "bad", text: "RFID tags are 24 hex characters." });
      buzz(false);
      scanRef.current?.focus();
      return;
    }
    setEpc(next);
    setBanner(null);
    tagRef.current?.focus();
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!product || !canSubmit) return;
    setBusy(true);
    setBanner(null);
    try {
      const data = await readJson("/api/warehouse/assets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          epc,
          assetTag: tag,
          purchaseDate,
          purchasePrice: price,
        }),
      });
      const id = typeof data.id === "string" ? data.id : "";
      const message = typeof data.message === "string" ? data.message : `Asset ${id} added.`;
      if (!id) throw new Error("Lasso did not return the new asset.");
      const added = tag.trim();
      setSerials((current) => (duplicateAssetTag(current, added) ? current : [...current, added]));
      setEpc("");
      setTag("");
      setSuccess({ id, message, demo: data.demo === true });
      setBanner(null);
      buzz(true);
      scanRef.current?.focus();
    } catch (error) {
      setBanner({ tone: "bad", text: error instanceof Error ? error.message : "Lasso did not add that asset." });
      buzz(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="wh-stack" onSubmit={(event) => void onSubmit(event)}>
      <p className="wh-lead">Add a serialized asset to an item already in Lasso. Scan the RFID tag, then enter the asset tag number.</p>
      {loadError ? <p className="wh-banner bad" role="status">{loadError}</p> : null}
      {success ? (
        <div className="wh-banner ok" role="status">
          <p>{success.demo ? `Sample asset ${success.id}` : `Asset ${success.id} added.`}</p>
          {success.demo ? <p>Lasso was not called.</p> : null}
        </div>
      ) : null}
      {banner ? <p className={`wh-banner ${banner.tone}`} role="status">{banner.text}</p> : null}
      {!product ? (
        <>
          <label className="wh-field">
            Search items
            <input
              name="item"
              value={query}
              autoFocus
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={loading ? "Loading items…" : "Type an item name"}
              disabled={loading || Boolean(loadError)}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {query.trim() && matches.length === 0 && !loading ? <p className="quiet">No items match that.</p> : null}
          {matches.length > 0 ? (
            <ul className="wh-picks">
              {matches.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => pick(item)}>{item.name}</button>
                </li>
              ))}
            </ul>
          ) : null}
          {matches.length === 25 ? <p className="quiet">Keep typing to narrow the list.</p> : null}
        </>
      ) : (
        <>
          <section className="wh-asset" aria-label="Selected item">
            <h2 className="wh-item-name">{product.name}</h2>
            <p className="quiet">Serialized asset</p>
            {untracked ? <p className="wh-aside">{untracked}</p> : null}
            {stockState === "loading" ? <p className="quiet">Checking this item…</p> : null}
            {stockState === "error" ? (
              <p className="wh-banner warn" role="status">Couldn&apos;t check this item&apos;s existing asset tags.</p>
            ) : null}
            <button
              className="wh-text-btn"
              type="button"
              onClick={() => {
                setProduct(null);
                setEpc("");
                setTag("");
                setStockState("idle");
              }}
            >
              Change item
            </button>
          </section>
          <label className="wh-field">
            RFID tag
            <ScanField
              ref={scanRef}
              name="epc"
              aria-label="RFID tag"
              disabled={busy}
              onScan={onScan}
            />
          </label>
          {epc ? <p className="wh-item-barcode">EPC {epc}</p> : null}
          <label className="wh-field">
            Asset tag #
            <input
              ref={tagRef}
              name="assetTag"
              value={tag}
              required
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              onChange={(event) => setTag(event.target.value)}
            />
          </label>
          {tagTaken ? <p className="wh-banner warn" role="status">{duplicateTagWarning(tag)}</p> : null}
          <label className="wh-field">
            Purchase date
            <input
              name="purchaseDate"
              type="date"
              required
              value={purchaseDate}
              aria-label="Purchase date"
              disabled={busy}
              onChange={(event) => setPurchaseDate(event.target.value)}
            />
          </label>
          <label className="wh-field">
            Purchase price
            <input
              name="purchasePrice"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Optional"
              aria-label="Purchase price"
              value={price}
              disabled={busy}
              onChange={(event) => setPrice(event.target.value)}
            />
          </label>
          {priceError ? <p className="wh-banner bad" role="status">{priceError}</p> : null}
          <button className="wh-go" type="submit" disabled={!canSubmit}>
            {busy ? "Adding…" : "Add asset"}
          </button>
        </>
      )}
    </form>
  );
}
