"use client";

import { useState } from "react";
import { formatMoney } from "../../lib/crm/format";
import {
  ROUTING_APPROVE,
  ROUTING_BUCKETS,
  ROUTING_DISMISS,
  type NeedsRoutingCharge,
} from "../../lib/crm/needs-routing";
import { crmSend } from "./api";

const DISMISS_LABEL: Record<(typeof ROUTING_DISMISS)[number], string> = {
  vinyl: "Vinyl Co",
  "emergency services": "Emergency Services",
  personal: "Personal",
  deny: "Deny",
};

function amountText(charge: NeedsRoutingCharge): string {
  if (charge.amount == null) return charge.amountLabel || "—";
  return formatMoney(charge.amount);
}

export default function NeedsRoutingPanel({
  initialPending,
  shows,
  error,
}: {
  initialPending: NeedsRoutingCharge[];
  shows: string[];
  error?: string;
}) {
  const [pending, setPending] = useState(initialPending);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState(error ?? "");
  const [reroute, setReroute] = useState<Record<string, string>>({});
  const [dismiss, setDismiss] = useState<Record<string, string>>({});

  async function decide(id: string, decision: string) {
    setBusyId(id);
    setMessage("");
    try {
      const data = await crmSend("/api/crm/pl/needs-routing", "POST", { id, decision });
      const next = Array.isArray(data.pending) ? (data.pending as NeedsRoutingCharge[]) : pending.filter((row) => row.id !== id);
      setPending(next);
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "That decision did not save.");
    } finally {
      setBusyId(null);
    }
  }

  if (error && pending.length === 0) {
    return (
      <section className="card">
        <header>
          <h2>Needs Routing</h2>
          <p>{error}</p>
        </header>
      </section>
    );
  }

  return (
    <section className="card">
      <header>
        <h2>Needs Routing</h2>
        <p>Unreviewed charges from the Event P&L sheet. Approve writes ok. Re-route and Dismiss write the choice you pick.</p>
      </header>
      {message ? <p className="error">{message}</p> : null}
      {pending.length === 0 ? <p>No charges waiting for a decision.</p> : null}
      <div className="routing-list">
        {pending.map((charge) => {
          const busy = busyId === charge.id;
          const rerouteValue = reroute[charge.id] ?? "";
          const dismissValue = dismiss[charge.id] ?? "";
          return (
            <article key={charge.id} className="routing-card">
              <div className="routing-main">
                <strong>{charge.merchant}</strong>
                <p className="quiet">
                  {charge.date || "No date"} · {charge.type || "Charge"} · {amountText(charge)}
                </p>
                <p>
                  Suggested show: {charge.suggestedShow || "None"}
                  {charge.confidence ? ` · ${charge.confidence}` : ""}
                </p>
                {charge.why ? <p className="quiet">{charge.why}</p> : null}
              </div>
              <div className="routing-actions">
                {charge.suggestedShow ? (
                  <button
                    className="primary solid"
                    type="button"
                    disabled={busy}
                    onClick={() => decide(charge.id, ROUTING_APPROVE)}
                  >
                    Approve
                  </button>
                ) : null}
                <label>
                  Re-route
                  <select
                    value={rerouteValue}
                    disabled={busy}
                    onChange={(event) => {
                      const value = event.target.value;
                      setReroute((current) => ({ ...current, [charge.id]: value }));
                      if (value) void decide(charge.id, value);
                    }}
                  >
                    <option value="">Choose a show</option>
                    {shows.map((show) => (
                      <option key={show} value={show}>{show}</option>
                    ))}
                    {ROUTING_BUCKETS.map((bucket) => (
                      <option key={bucket} value={bucket}>{bucket}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Dismiss
                  <select
                    value={dismissValue}
                    disabled={busy}
                    onChange={(event) => {
                      const value = event.target.value;
                      setDismiss((current) => ({ ...current, [charge.id]: value }));
                      if (value) void decide(charge.id, value);
                    }}
                  >
                    <option value="">Other / deny</option>
                    {ROUTING_DISMISS.map((choice) => (
                      <option key={choice} value={choice}>{DISMISS_LABEL[choice]}</option>
                    ))}
                  </select>
                </label>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
