"use client";

import Link from "next/link";
import { useState } from "react";
import ThemeToggle from "../ThemeToggle";

export default function FinanceChrome({
  email,
  demo,
  heading,
  children,
}: {
  email: string;
  demo: boolean;
  heading?: { eyebrow: string; title: string; sub?: string };
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const eyebrow = heading?.eyebrow ?? "Company";
  const title = heading?.title ?? "Financials";
  const sub = heading ? heading.sub : "Emergency Services, Vinyl Co, and Event Technology.";
  return (
    <>
      {demo ? (
        <div className="demo-banner">
          Sample data only. Nothing here is connected to Google or QuickBooks. Turn DEMO_MODE off before real use.
        </div>
      ) : null}
      <div className="shell crm-shell">
        <header className="top finance-top">
          <a className="brand" href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="FDC Event Technology" />
          </a>
          <div className="finance-title">
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            {sub ? <p className="sub">{sub}</p> : null}
          </div>
          <div className="top-actions finance-desktop-actions">
            <span className="who">{email}</span>
            <Link className="ghost" href="/">
              Operations
            </Link>
            <Link className="ghost" href="/crm">
              Sales CRM
            </Link>
            <Link className="ghost" href="/crm/pl">
              Project P&L
            </Link>
            <Link className="ghost" href="/tasks">
              Tasks
            </Link>
            <ThemeToggle />
            <form action="/api/auth/logout" method="post">
              <button className="ghost" type="submit">
                Sign out
              </button>
            </form>
          </div>
          <button
            className="finance-menu-button"
            type="button"
            aria-expanded={open}
            aria-controls="finance-menu"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </header>
        {open ? (
          <div className="crm-drawer finance-menu" id="finance-menu">
            <p className="quiet">{email}</p>
            <nav aria-label="Financials">
              <Link href="/" onClick={() => setOpen(false)}>
                Operations
              </Link>
              <Link href="/crm" onClick={() => setOpen(false)}>
                Sales CRM
              </Link>
              <Link href="/crm/pl" onClick={() => setOpen(false)}>
                Project P&L
              </Link>
              <Link href="/tasks" onClick={() => setOpen(false)}>
                Tasks
              </Link>
            </nav>
            <ThemeToggle />
            <form action="/api/auth/logout" method="post">
              <button className="primary solid" type="submit">
                Sign out
              </button>
            </form>
          </div>
        ) : null}
        {children}
      </div>
    </>
  );
}
