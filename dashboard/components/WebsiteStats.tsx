"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import EmergencyVinylCard from "./EmergencyVinylCard";
import ThemeToggle from "./ThemeToggle";
import WebsiteTrafficCard from "./WebsiteTrafficCard";
import type { EmergencyVinylSnapshot, WebsiteTrafficSnapshot } from "../lib/website-traffic";

export default function WebsiteStats({
  email,
  demo,
  snapshot,
  fdcemergency,
  showFinance = false,
}: {
  email: string;
  demo: boolean;
  snapshot: WebsiteTrafficSnapshot | null;
  fdcemergency: EmergencyVinylSnapshot;
  showFinance?: boolean;
}) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  function refresh() {
    setRefreshing(true);
    router.refresh();
    window.setTimeout(() => setRefreshing(false), 600);
  }

  return (
    <>
      {demo ? (
        <div className="demo-banner">
          Sample data only. Nothing here is connected to Google or Todoist. Turn DEMO_MODE off before real use.
        </div>
      ) : null}
      <div className="shell ops-shell websites-shell">
        <header className="top ops-top">
          <a className="brand" href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="FDC Event Technology" />
          </a>
          <div className="ops-title">
            <p className="eyebrow">Operations</p>
            <h1>Website Stats</h1>
            <p className="sub">fdcav.com and fdcemergency.com · 28-day snapshots</p>
          </div>
          <div className="top-actions ops-desktop-actions">
            <span className="who">{email}</span>
            <Link className="ghost" href="/">
              Operations
            </Link>
            <Link className="ghost" href="/warehouse">
              Warehouse
            </Link>
            <Link className="ghost" href="/cables">
              Cable packages
            </Link>
            <Link className="ghost" href="/crm">
              Sales CRM
            </Link>
            <Link className="ghost" href="/tasks">
              Tasks
            </Link>
            {showFinance ? (
              <Link className="ghost" href="/financials">
                Financials
              </Link>
            ) : null}
            {showFinance ? (
              <Link className="ghost" href="/crm/pl">
                Project P&L
              </Link>
            ) : null}
            <button className="ghost" type="button" onClick={refresh} disabled={refreshing}>
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <ThemeToggle />
            <form action="/api/auth/logout" method="post">
              <button className="ghost" type="submit">
                Sign out
              </button>
            </form>
          </div>
          <div className="ops-mobile-bar">
            <button className="ghost" type="button" onClick={refresh} disabled={refreshing}>
              {refreshing ? "…" : "Refresh"}
            </button>
            <button
              className="ops-menu-button"
              type="button"
              aria-expanded={menuOpen}
              aria-controls="websites-menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? "Close" : "Menu"}
            </button>
          </div>
        </header>
        {menuOpen ? (
          <div className="ops-menu" id="websites-menu">
            <p className="ops-menu-who">{email}</p>
            <nav aria-label="Website Stats">
              <Link href="/" onClick={() => setMenuOpen(false)}>
                Operations
              </Link>
              <Link href="/warehouse" onClick={() => setMenuOpen(false)}>
                Warehouse
              </Link>
              <Link href="/cables" onClick={() => setMenuOpen(false)}>
                Cable packages
              </Link>
              <Link href="/crm" onClick={() => setMenuOpen(false)}>
                Sales CRM
              </Link>
              <Link href="/tasks" onClick={() => setMenuOpen(false)}>
                Tasks
              </Link>
              {showFinance ? (
                <Link href="/financials" onClick={() => setMenuOpen(false)}>
                  Financials
                </Link>
              ) : null}
              {showFinance ? (
                <Link href="/crm/pl" onClick={() => setMenuOpen(false)}>
                  Project P&L
                </Link>
              ) : null}
            </nav>
            <ThemeToggle />
            <form action="/api/auth/logout" method="post">
              <button className="ghost" type="submit">
                Sign out
              </button>
            </form>
          </div>
        ) : null}

        <div className="websites-stack">
          <WebsiteTrafficCard snapshot={snapshot} />
          <EmergencyVinylCard snapshot={fdcemergency} />
        </div>
        <p className="footnote">Website stats are read-only. Times are America/Indianapolis.</p>
      </div>
    </>
  );
}
