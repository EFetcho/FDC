"use client";

import { useMemo, useState } from "react";
import SignalDiagram, { type TitleMeta } from "./SignalDiagram";
import type { CablePackage } from "../../lib/cable-package/types";

type Tab = "video" | "audio" | "pull";

export default function WiringBoard({
  pkg,
  meta,
  pullList,
}: {
  pkg: CablePackage;
  meta: Omit<TitleMeta, "page">;
  pullList?: React.ReactNode;
}) {
  const tabs = useMemo(() => {
    const items: { id: Tab; label: string }[] = [];
    if (pkg.wiring.video) items.push({ id: "video", label: "Video Wiring" });
    if (pkg.wiring.audio) items.push({ id: "audio", label: "Audio Wiring" });
    items.push({ id: "pull", label: "Combined / Pull List" });
    return items;
  }, [pkg.wiring.audio, pkg.wiring.video]);
  const [tab, setTab] = useState<Tab>(tabs[0]?.id ?? "pull");
  const active = tabs.some((item) => item.id === tab) ? tab : tabs[0]?.id ?? "pull";

  return (
    <div>
      <div className="cable-tabs no-print" role="tablist" aria-label="Wiring sheets">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active === item.id}
            className={active === item.id ? "cable-tab active" : "cable-tab"}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {active === "video" && pkg.wiring.video ? <SignalDiagram sheet={pkg.wiring.video} meta={{ ...meta, page: "1" }} /> : null}
      {active === "audio" && pkg.wiring.audio ? <SignalDiagram sheet={pkg.wiring.audio} meta={{ ...meta, page: pkg.wiring.video ? "2" : "1" }} /> : null}
      {active === "pull" ? pullList ?? <PullSummary pkg={pkg} /> : null}
    </div>
  );
}

function PullSummary({ pkg }: { pkg: CablePackage }) {
  return (
    <table className="cable-table">
      <thead>
        <tr>
          <th>SKU</th>
          <th>Item</th>
          <th>Qty</th>
          <th>Base + spare</th>
        </tr>
      </thead>
      <tbody>
        {pkg.lines.map((line) => (
          <tr key={line.id}>
            <td data-label="SKU">{line.productId ?? "Pull note"}</td>
            <td data-label="Item">{line.name}</td>
            <td data-label="Qty">{line.quantity}</td>
            <td data-label="Base + spare">
              {line.base} + {line.spare}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
