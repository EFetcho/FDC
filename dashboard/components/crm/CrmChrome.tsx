"use client";

import Link from "next/link";
import { useState } from "react";
import ThemeChoice from "./ThemeChoice";
import type { Role } from "../../lib/crm/types";

const LINKS = [
  { id: "pipeline", href: "/crm", label: "Pipeline" },
  { id: "reports", href: "/crm/reports", label: "Reports" },
  { id: "companies", href: "/crm/companies", label: "Companies" },
  { id: "activity", href: "/crm/admin/activity", label: "Activity" },
  { id: "settings", href: "/crm/settings", label: "Settings" },
] as const;

export default function CrmChrome({
  session,
  current,
  children,
}: {
  session: { name: string; role: Role; demo: boolean };
  current: "pipeline" | "reports" | "companies" | "settings" | "deal" | "activity";
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const links = LINKS.filter((link) => session.role === "ADMIN" || (link.id !== "settings" && link.id !== "activity"));

  return (
    <>
      {session.demo ? (
        <div className="demo-banner">
          Sample CRM preview. Google sign-in is skipped while DEMO_MODE is on. Turn it off before the real site uses this.
        </div>
      ) : null}
      <div className="shell crm-shell">
        <header className="top">
          <a className="brand" href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="FDC Event Technology" />
          </a>
          <div>
            <p className="eyebrow">Event Technology · Sales</p>
            <h1>Sales CRM</h1>
            <p className="sub">AV pipeline, Lasso quotes, and follow-ups for the Fort Wayne team.</p>
          </div>
          <div className="top-actions desktop-actions">
            <span className="who">
              {session.name} · {session.role === "ADMIN" ? "Admin" : "Sales"}
            </span>
            <Link className="ghost" href="/">
              Operations
            </Link>
            <ThemeChoice />
            <form action="/api/crm/auth/logout" method="post">
              <button className="ghost" type="submit">
                Sign out
              </button>
            </form>
          </div>
          <button className="menu-button" type="button" aria-expanded={open} aria-controls="crm-drawer" onClick={() => setOpen((value) => !value)}>
            {open ? "Close" : "Menu"}
          </button>
        </header>
        <nav className="crm-nav desktop-nav" aria-label="CRM">
          {links.map((link) => (
            <Link key={link.id} href={link.href} aria-current={current === link.id ? "page" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
        {open ? (
          <div className="crm-drawer" id="crm-drawer">
            <p className="quiet">
              {session.name} · {session.role === "ADMIN" ? "Admin" : "Sales"}
            </p>
            <nav aria-label="CRM">
              {links.map((link) => (
                <Link key={link.id} href={link.href} aria-current={current === link.id ? "page" : undefined} onClick={() => setOpen(false)}>
                  {link.label}
                </Link>
              ))}
              <Link href="/">Operations</Link>
            </nav>
            <ThemeChoice />
            <form action="/api/crm/auth/logout" method="post">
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
