import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCablesPage } from "../../../lib/cable-package/guard";
import { loadShowDetail } from "../../../lib/cable-package/shows";
import { friendlyError } from "../../../lib/errors";

export const dynamic = "force-dynamic";

function money(value: number | null): string {
  if (value == null) return "Total not listed";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export default async function CableShowPage({ params }: { params: Promise<{ orderId: string }> }) {
  await requireCablesPage();
  const { orderId } = await params;
  let detail: Awaited<ReturnType<typeof loadShowDetail>> | null = null;
  let error = "";
  try {
    detail = await loadShowDetail(orderId);
  } catch (err) {
    error = friendlyError(err, "That show could not be loaded.");
  }
  if (!detail && !error) notFound();

  return (
    <div className="shell cable-shell">
      <header className="cable-top">
        <div>
          <p className="eyebrow">Cable packages</p>
          <h1>{detail?.show.eventName ?? "Show"}</h1>
          <p>
            {detail ? `${detail.show.orderName} · ${money(detail.show.total)} · ${detail.show.locked ? "Total locked" : "Total open"}` : error}
          </p>
        </div>
        <div className="cable-actions">
          <Link className="ghost" href="/cables">
            All shows
          </Link>
        </div>
      </header>
      {detail?.sample ? <p className="cable-empty">Sample show. Lasso is not connected.</p> : null}
      {error ? <p className="cable-empty">{error}</p> : null}
      <div className="cable-rooms">
        {detail?.rooms.map((view) => (
          <article className="cable-card" key={view.room.id}>
            <Link href={`/cables/${encodeURIComponent(orderId)}/${encodeURIComponent(view.room.id)}`}>
              <h2>
                {view.room.name}
                {view.room.copies > 1 ? ` ×${view.room.copies}` : ""}
              </h2>
              <div className="cable-meta">
                <span>{view.room.dimensions.raw ?? "Dimensions not in the group name"}</span>
                <span>{view.room.gear.length} gear lines</span>
                <span>{view.pkg.lines.length} cable lines</span>
                {view.room.flowed.length > 0 ? <span className="cable-pill warn">{view.room.flowed.length} quote-only flowed</span> : null}
                {view.saved ? <span className="cable-pill">Draft saved</span> : <span className="cable-pill">Suggested defaults</span>}
              </div>
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
