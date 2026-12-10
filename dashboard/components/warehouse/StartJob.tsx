import Link from "next/link";
import type { SheetProgress } from "../../lib/warehouse/orders";

function label(kind: "pull" | "return", progress: SheetProgress | null): string {
  if (progress === "paused") return kind === "pull" ? "Resume pull" : "Resume return";
  if (progress === "active") return kind === "pull" ? "Open pull sheet" : "Open return sheet";
  if (progress === "complete") return kind === "pull" ? "Pull complete" : "Return complete";
  return kind === "pull" ? "Start pull" : "Start return";
}

export default function StartJob({
  orderId,
  pullProgress,
  returnProgress,
}: {
  orderId: string;
  pullProgress: SheetProgress | null;
  returnProgress: SheetProgress | null;
}) {
  return (
    <div className="wh-stack">
      <Link className="wh-go" href={`/warehouse/${orderId}/sheet?kind=pull`}>{label("pull", pullProgress)}</Link>
      <Link className="wh-secondary" href={`/warehouse/${orderId}/sheet?kind=return`}>{label("return", returnProgress)}</Link>
    </div>
  );
}
