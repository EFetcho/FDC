"use client";

import { useState, type ReactNode } from "react";

export default function AssetsHome({ flow, add }: { flow: ReactNode; add: ReactNode }) {
  const [mode, setMode] = useState<"rfid" | "add">("rfid");
  return (
    <>
      <div className="wh-tabs" role="tablist" aria-label="Assets">
        <button type="button" aria-current={mode === "rfid" ? "page" : undefined} onClick={() => setMode("rfid")}>
          RFID transition
        </button>
        <button type="button" aria-current={mode === "add" ? "page" : undefined} onClick={() => setMode("add")}>
          Add asset
        </button>
      </div>
      {mode === "add" ? add : flow}
    </>
  );
}
