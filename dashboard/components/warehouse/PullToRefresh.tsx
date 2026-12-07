"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

async function bustCache(): Promise<void> {
  await fetch("/api/warehouse/refresh", { method: "POST" });
}

export function RefreshButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="wh-refresh"
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void bustCache()
          .then(() => router.refresh())
          .finally(() => setBusy(false));
      }}
    >
      {busy ? "Refreshing" : "Refresh"}
    </button>
  );
}

export default function PullToRefresh({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [note, setNote] = useState("");

  return (
    <div
      onTouchStart={(event) => {
        if (window.scrollY > 8) return;
        const y = event.touches[0]?.clientY ?? 0;
        event.currentTarget.dataset.y = String(y);
      }}
      onTouchEnd={(event) => {
        const start = Number(event.currentTarget.dataset.y || "0");
        const end = event.changedTouches[0]?.clientY ?? start;
        delete event.currentTarget.dataset.y;
        if (window.scrollY > 8 || end - start < 80) return;
        setNote("Refreshing…");
        void bustCache()
          .then(() => router.refresh())
          .finally(() => setNote(""));
      }}
    >
      {note ? <p className="wh-pull">{note}</p> : <p className="wh-pull">Pull down to refresh</p>}
      {children}
    </div>
  );
}
