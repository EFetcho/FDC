"use client";

import { useEffect, useState } from "react";
import {
  formatLeadBreakdown,
  formatSearchCtr,
  formatWebsiteTrafficCount,
  formatWebsiteTrafficUpdated,
} from "../lib/website-traffic-format";
import type { WebsiteTrafficSnapshot } from "../lib/website-traffic";

type LoadState =
  | { status: "loading" }
  | { status: "empty" }
  | { status: "error"; message: string }
  | { status: "ready"; snapshot: WebsiteTrafficSnapshot };

export default function WebsiteTrafficCard({ refreshKey = 0 }: { refreshKey?: number }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/website-traffic", { cache: "no-store" });
        const data = (await response.json().catch(() => ({}))) as {
          snapshot?: WebsiteTrafficSnapshot | null;
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || "Website traffic could not be loaded.");
        if (cancelled) return;
        if (!data.snapshot) {
          setState({ status: "empty" });
          return;
        }
        setState({ status: "ready", snapshot: data.snapshot });
      } catch (error) {
        if (cancelled) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : "Website traffic could not be loaded.",
        });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <section className="card traffic-card span-2" id="website-traffic">
      <header className="traffic-head">
        <div>
          <h2>
            Website Traffic & Leads <span className="traffic-site">(fdcav.com)</span>
          </h2>
          {state.status === "ready" ? (
            <p className="traffic-updated">
              <span className="badge">{state.snapshot.periodLabel}</span>
              <span>{formatWebsiteTrafficUpdated(state.snapshot.updatedAt)}</span>
            </p>
          ) : null}
        </div>
      </header>

      {state.status === "loading" ? <p className="empty">Loading website snapshot…</p> : null}
      {state.status === "empty" ? <p className="empty">No website snapshot synced yet</p> : null}
      {state.status === "error" ? <p className="error">{state.message}</p> : null}
      {state.status === "ready" ? <TrafficBody snapshot={state.snapshot} /> : null}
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
      <div className="traffic-kpis" aria-label="Website totals">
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
