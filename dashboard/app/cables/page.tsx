import Link from "next/link";
import { requireCablesPage } from "../../lib/cable-package/guard";
import { listConfirmedShows } from "../../lib/cable-package/shows";
import { friendlyError } from "../../lib/errors";

export const dynamic = "force-dynamic";

function money(value: number | null): string {
  if (value == null) return "Total not listed";
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function day(value: string): string {
  if (!value) return "Date not set";
  return value.slice(0, 10);
}

export default async function CablesPage() {
  const viewer = await requireCablesPage();
  let shows: Awaited<ReturnType<typeof listConfirmedShows>> | null = null;
  let error = "";
  try {
    shows = await listConfirmedShows();
  } catch (err) {
    error = friendlyError(err, "Confirmed shows could not be loaded from Lasso.");
  }

  return (
    <div className="shell cable-shell">
      <header className="cable-top">
        <div>
          <p className="eyebrow">Operations</p>
          <h1>Cable packages</h1>
          <p>Confirmed shows, one pull sheet per room. Signed in as {viewer.name}.</p>
        </div>
        <div className="cable-actions no-print">
          <Link className="ghost" href="/">
            Operations
          </Link>
          <Link className="ghost" href="/warehouse">
            Warehouse
          </Link>
        </div>
      </header>

      {shows?.sample ? <p className="cable-empty">Sample show only. LASSO_API_KEY is not set, so Lasso is not being called.</p> : null}
      {shows?.warning ? <p className="cable-empty">{shows.warning}</p> : null}
      {error ? <p className="cable-empty">{error}</p> : null}
      {!error && shows && shows.shows.length === 0 ? <p className="cable-empty">No upcoming confirmed gear orders are on the list.</p> : null}

      <div className="cable-list">
        {shows?.shows.map((show) => (
          <article className="cable-card" key={show.orderId}>
            <Link href={`/cables/${encodeURIComponent(show.orderId)}`}>
              <h2>{show.eventName}</h2>
              <div className="cable-meta">
                <span>{show.orderName}</span>
                <span>
                  {day(show.dateBegin || show.leavesAt)}
                  {show.dateEnd && show.dateEnd !== show.dateBegin ? ` – ${day(show.dateEnd)}` : ""}
                </span>
                <span>{money(show.total)}</span>
                <span className="cable-pill">{show.statusLabel}</span>
                {show.locked ? <span className="cable-pill lock">Total locked</span> : <span className="cable-pill">Total open</span>}
              </div>
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
