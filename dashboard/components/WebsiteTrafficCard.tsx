import {
  formatLeadBreakdown,
  formatSearchCtr,
  formatWebsiteTrafficCount,
  formatWebsiteTrafficUpdated,
} from "../lib/website-traffic-format";
import type { WebsiteTrafficSnapshot } from "../lib/website-traffic";

export default function WebsiteTrafficCard({ snapshot }: { snapshot: WebsiteTrafficSnapshot | null }) {
  return (
    <section className="card traffic-card" id="fdcav">
      <header className="traffic-head">
        <div>
          <h2>
            FDC Event Technology <span className="traffic-site">(fdcav.com)</span>
          </h2>
          <p className="traffic-updated">
            <span>Website Traffic & Leads</span>
            {snapshot ? (
              <>
                <span className="badge">{snapshot.periodLabel}</span>
                <span>{formatWebsiteTrafficUpdated(snapshot.updatedAt)}</span>
              </>
            ) : null}
          </p>
        </div>
      </header>

      {!snapshot ? <p className="empty">No website snapshot synced yet</p> : <TrafficBody snapshot={snapshot} />}
    </section>
  );
}

function TrafficBody({ snapshot }: { snapshot: WebsiteTrafficSnapshot }) {
  const { ga4, searchConsole } = snapshot;
  const maxSessions = Math.max(1, ...ga4.channels.map((row) => row.sessions));
  const pages = ga4.topPages.slice(0, 5);
  const queries = searchConsole?.topQueries.slice(0, 5) ?? [];

  return (
    <>
      <div className="traffic-kpis" aria-label="fdcav.com totals">
        <Kpi value={ga4.activeUsers} label="Visitors" />
        <Kpi value={ga4.sessions} label="Sessions" />
        <Kpi value={ga4.pageviews} label="Pageviews" />
        <div className="traffic-kpi">
          <b>{formatWebsiteTrafficCount(ga4.realLeads.total)}</b>
          <span>Real Leads</span>
          <small>{formatLeadBreakdown(ga4.realLeads)}</small>
        </div>
      </div>

      <div className="traffic-split">
        <div>
          <h3>Traffic Sources</h3>
          {ga4.channels.length === 0 ? <p className="empty">No channel data in this snapshot.</p> : null}
          <ul className="traffic-sources">
            {ga4.channels.map((row) => (
              <li key={row.channel}>
                <div className="traffic-source-meta">
                  <span>{row.channel}</span>
                  <b>{formatWebsiteTrafficCount(row.sessions)}</b>
                </div>
                <div className="traffic-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(4, (row.sessions / maxSessions) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Top Pages</h3>
          {pages.length === 0 ? <p className="empty">No page data in this snapshot.</p> : null}
          <ol className="traffic-pages">
            {pages.map((page) => (
              <li key={page.path}>
                <span className="traffic-path">{page.path}</span>
                <b>{formatWebsiteTrafficCount(page.views)}</b>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {searchConsole ? (
        <footer className="traffic-search">
          <div className="traffic-search-head">
            <h3>Google Search</h3>
            <p>
              {searchConsole.periodLabel} · {formatWebsiteTrafficCount(searchConsole.clicks)} clicks ·{" "}
              {formatWebsiteTrafficCount(searchConsole.impressions)} impressions · {formatSearchCtr(searchConsole.ctr)} CTR
            </p>
          </div>
          {queries.length > 0 ? (
            <ul className="traffic-queries">
              {queries.map((row) => (
                <li key={row.query}>
                  <span>{row.query}</span>
                  <b>{formatWebsiteTrafficCount(row.clicks)}</b>
                </li>
              ))}
            </ul>
          ) : null}
        </footer>
      ) : null}
    </>
  );
}

function Kpi({ value, label }: { value: number; label: string }) {
  return (
    <div className="traffic-kpi">
      <b>{formatWebsiteTrafficCount(value)}</b>
      <span>{label}</span>
    </div>
  );
}
