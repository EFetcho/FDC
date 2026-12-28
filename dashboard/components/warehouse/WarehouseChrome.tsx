"use client";

import Link from "next/link";
import { useState } from "react";
import ThemeToggle from "../ThemeToggle";
import { roleLabel } from "../../lib/crm/access";
import type { Role } from "../../lib/crm/types";

export default function WarehouseChrome({
  name,
  role,
  demo,
  sample,
  showOps,
  showFinance,
  showTasks = false,
  accountTitle,
  signOutOps = false,
  kiosk = false,
  title,
  children,
}: {
  name: string;
  role: Role;
  demo: boolean;
  sample?: boolean;
  showOps: boolean;
  showFinance: boolean;
  showTasks?: boolean;
  accountTitle?: string;
  signOutOps?: boolean;
  kiosk?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const who = kiosk ? "Warehouse Kiosk" : accountTitle ? `${name} · ${accountTitle}` : `${name} · ${roleLabel(role)}`;
  return (
    <>
      {demo ? (
        <div className="demo-banner">Sample sign-in. Google is skipped while DEMO_MODE is on.</div>
      ) : null}
      {sample ? (
        <div className="demo-banner">Sample warehouse data. LASSO_API_KEY is not set, so Lasso is not being called.</div>
      ) : null}
      <div className="wh-shell">
        <header className="wh-top">
          <a href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="" />
          </a>
          <div className="wh-title">
            <p className="eyebrow">Event Technology</p>
            <h1>{title}</h1>
            {kiosk ? <p className="wh-kiosk-badge">Warehouse Kiosk</p> : null}
          </div>
          <button className="wh-menu" type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            {open ? "Close" : "Menu"}
          </button>
        </header>
        {open ? (
          <div className="wh-drawer" id="warehouse-menu">
            <p className="quiet">{who}</p>
            <Link href="/warehouse" onClick={() => setOpen(false)}>Jobs</Link>
            <Link href="/warehouse/assets" onClick={() => setOpen(false)}>Assets</Link>
            {kiosk ? null : <Link href="/cables" onClick={() => setOpen(false)}>Cable packages</Link>}
            {kiosk || !showTasks ? null : <Link href="/tasks" onClick={() => setOpen(false)}>Tasks</Link>}
            {kiosk || !showOps ? null : <Link href="/">Operations</Link>}
            {kiosk || !showOps ? null : <Link href="/crm">Sales CRM</Link>}
            {kiosk || !showFinance ? null : <Link href="/financials">Financials</Link>}
            <ThemeToggle />
            {kiosk ? (
              <form action="/api/warehouse/kiosk/logout" method="post">
                <button className="wh-go" type="submit">Sign out</button>
              </form>
            ) : (
              <form action={signOutOps ? "/api/auth/logout" : "/api/crm/auth/logout"} method="post">
                {signOutOps ? null : <input type="hidden" name="next" value="/warehouse/login" />}
                <button className="wh-go" type="submit">Sign out</button>
              </form>
            )}
          </div>
        ) : null}
        {children}
      </div>
    </>
  );
}
