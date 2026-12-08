"use client";

import { useEffect, useState } from "react";
import { RF_POWER, RF_STORAGE_KEY, parseDwResult, powerIntent, rfLevel, type RfLevelId } from "../../lib/warehouse/rf-power";

type IntentApi = {
  send: (params: unknown, callback?: (result: unknown) => void) => void;
  startListening?: (callback: (result: unknown) => void) => void;
  BROADCAST?: string;
};

type EbWindow = Window & { EB?: { Intent?: IntentApi } };

const listeners = new Set<(result: { ok: boolean; command: string }) => void>();
let listening = false;

function intentApi(): IntentApi | null {
  if (typeof window === "undefined") return null;
  const intent = (window as EbWindow).EB?.Intent;
  if (!intent || typeof intent.send !== "function") return null;
  return intent;
}

function ensureListening() {
  const intent = intentApi();
  if (!intent?.startListening || listening) return;
  listening = true;
  try {
    intent.startListening((payload) => {
      const parsed = parseDwResult(payload);
      if (!parsed) return;
      listeners.forEach((listen) => listen(parsed));
    });
  } catch {
    listening = false;
  }
}

export default function RfPower({ compact = false, profile = RF_POWER.profile }: { compact?: boolean; profile?: string }) {
  const [ready, setReady] = useState(false);
  const [inBrowser, setInBrowser] = useState(false);
  const [selected, setSelected] = useState<RfLevelId | "">("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    setInBrowser(Boolean(intentApi()));
    const saved = window.localStorage.getItem(RF_STORAGE_KEY);
    if (saved === "low" || saved === "medium" || saved === "high") setSelected(saved);
    setReady(true);
    ensureListening();
    const onResult = (result: { ok: boolean; command: string }) => {
      const id = result.command.replace("fdc-rf-power-", "");
      const level = rfLevel(id);
      const label = level ? `${level.label} (${level.dbm} dBm)` : "that level";
      setToast(result.ok ? `Power set to ${label}.` : `DataWedge did not set ${label}.`);
    };
    listeners.add(onResult);
    return () => {
      listeners.delete(onResult);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function choose(id: RfLevelId) {
    const intent = intentApi();
    const level = rfLevel(id);
    if (!intent || !level) return;
    const params = { ...powerIntent(id, profile), intentType: intent.BROADCAST || "broadcast" };
    try {
      intent.send(params, (result) => {
        const code = result && typeof result === "object" && "responseCode" in result ? Number((result as { responseCode?: number }).responseCode) : null;
        if (code != null && Number.isFinite(code) && code !== -1) setToast("DataWedge did not set the power.");
      });
    } catch {
      setToast("Couldn't reach Enterprise Browser.");
      return;
    }
    window.localStorage.setItem(RF_STORAGE_KEY, id);
    setSelected(id);
    if (!intent.startListening) setToast(`Sent ${level.label} (${level.dbm} dBm) to DataWedge.`);
  }

  return (
    <section className={compact ? "wh-rf compact" : "wh-rf"} aria-label="RF power">
      <h2>RF power</h2>
      <div className="wh-rf-row" role="group" aria-label="RFID transmit power">
        {RF_POWER.levels.map((level) => (
          <button
            key={level.id}
            type="button"
            aria-pressed={selected === level.id}
            disabled={!ready || !inBrowser}
            onClick={() => choose(level.id)}
          >
            {level.label}
            <small>{level.dbm} dBm</small>
          </button>
        ))}
      </div>
      {ready && !inBrowser ? <p className="wh-rf-note">Open this page in Zebra Enterprise Browser to change RF power.</p> : null}
      {toast ? <p className="wh-toast" role="status">{toast}</p> : null}
    </section>
  );
}
