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

  async function toggle(kind: Kind) {
    setBusy(kind);
    setError("");
    try {
      const response = await fetch(`/api/warehouse/jobs/${orderId}/start`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      const data = (await response.json()) as { error?: string; label?: string | null; started?: boolean };
      if (!response.ok) throw new Error(data.error || "That did not save.");
      const label = data.started ? data.label || (kind === "pull" ? "Pull started." : "Return started.") : null;
      if (kind === "pull") setPull(label);
      else setBack(label);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="wh-stack">
      {error ? <p className="wh-banner bad" role="alert">{error}</p> : null}
      <button className="wh-go" type="button" aria-pressed={Boolean(pull)} disabled={busy !== null} onClick={() => void toggle("pull")}>
        {busy === "pull" ? "Saving…" : pull ? "Pull started" : "Start pull"}
      </button>
      {pull ? <p className="wh-started-note" role="status">{pull}. Tap again to clear it.</p> : null}
      <button className="wh-secondary" type="button" aria-pressed={Boolean(back)} disabled={busy !== null} onClick={() => void toggle("return")}>
        {busy === "return" ? "Saving…" : back ? "Return started" : "Start return"}
      </button>
      {back ? <p className="wh-started-note" role="status">{back}. Tap again to clear it.</p> : null}
    </div>
  );
}
