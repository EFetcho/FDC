"use client";

import { useState } from "react";

type Kind = "pull" | "return";

export default function StartJob({
  orderId,
  pullLabel,
  returnLabel,
}: {
  orderId: string;
  pullLabel: string | null;
  returnLabel: string | null;
}) {
  const [pull, setPull] = useState(pullLabel);
  const [back, setBack] = useState(returnLabel);
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState("");

  async function start(kind: Kind) {
    setBusy(kind);
    setError("");
    try {
      const response = await fetch(`/api/warehouse/jobs/${orderId}/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      const data = (await response.json()) as { error?: string; label?: string };
      if (!response.ok) throw new Error(data.error || "That did not save.");
      if (kind === "pull") setPull(data.label || "Pull started.");
      else setBack(data.label || "Return started.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="wh-stack">
      {error ? <p className="wh-banner bad" role="alert">{error}</p> : null}
      {pull ? <p className="wh-banner ok" role="status">{pull}</p> : (
        <button className="wh-go" type="button" disabled={busy !== null} onClick={() => void start("pull")}>
          {busy === "pull" ? "Saving…" : "Start pull"}
        </button>
      )}
      {back ? <p className="wh-banner ok" role="status">{back}</p> : (
        <button className="wh-secondary" type="button" disabled={busy !== null} onClick={() => void start("return")}>
          {busy === "return" ? "Saving…" : "Start return"}
        </button>
      )}
    </div>
  );
}
