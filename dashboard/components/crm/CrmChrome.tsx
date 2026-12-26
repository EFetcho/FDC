"use client";

import Link from "next/link";
import { useState } from "react";
import { crmNavLinks, type CrmNavLink } from "../../lib/finance/nav";
import ThemeChoice from "./ThemeChoice";
import { roleLabel } from "../../lib/crm/access";
import type { Role } from "../../lib/crm/types";

export default function CrmChrome({
  session,
  current,
  showFinance = false,
  showProjectPl = false,
  heading,
  demoNote,
  signOutNext,
  limited = false,
  accountTitle,
  children,
}: {
  session: { name: string; role: Role; demo: boolean };
  current: CrmNavLink["id"] | "deal";
  showFinance?: boolean;
  showProjectPl?: boolean;
  heading?: { eyebrow: string; title: string; sub?: string };
  demoNote?: string;
  signOutNext?: "/tasks";
  limited?: boolean;
  accountTitle?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const links = limited
    ? [
        { id: "warehouse" as const, href: "/warehouse", label: "Warehouse" },
        { id: "tasks" as const, href: "/tasks", label: "Tasks" },
      ]
    : crmNavLinks({ role: session.role, showFinance, showProjectPl });
  const who = accountTitle ? `${session.name} · ${accountTitle}` : `${session.name} · ${roleLabel(session.role)}`;
  const eyebrow = heading?.eyebrow ?? "Event Technology · Sales";
  const title = heading?.title ?? "Sales CRM";
  const sub = heading ? heading.sub : "AV pipeline, Lasso quotes, and follow-ups for the team.";

  return (
    <>
      {session.demo ? (
        <div className="demo-banner">
          {demoNote ?? "Sample CRM preview. Google sign-in is skipped while DEMO_MODE is on. Turn it off before the real site uses this."}
        </div>
      ) : null}
      <div className="shell crm-shell">
        <header className="top crm-top">
          <a className="brand" href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="FDC Event Technology" />
          </a>
          <div className="crm-title">
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            {sub ? <p className="sub">{sub}</p> : null}
          </div>
          <div className="top-actions desktop-actions">
            <span className="who">{who}</span>
            {limited ? null : (
              <Link className="ghost" href="/">
                Operations
              </Link>
            )}
            <ThemeChoice />
            <form action={limited ? "/api/auth/logout" : "/api/crm/auth/logout"} method="post">
              {limited || !signOutNext ? null : <input type="hidden" name="next" value={signOutNext} />}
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
            <p className="quiet">{who}</p>
            <nav aria-label="CRM">
              {links.map((link) => (
                <Link key={link.id} href={link.href} aria-current={current === link.id ? "page" : undefined} onClick={() => setOpen(false)}>
                  {link.label}
                </Link>
              ))}
              {limited ? null : <Link href="/">Operations</Link>}
            </nav>
            <ThemeChoice />
            <form action={limited ? "/api/auth/logout" : "/api/crm/auth/logout"} method="post">
              {limited || !signOutNext ? null : <input type="hidden" name="next" value={signOutNext} />}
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
