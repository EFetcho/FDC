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
  heading,
  demoNote,
  signOutNext,
  children,
}: {
  session: { name: string; role: Role; demo: boolean };
  current: CrmNavLink["id"] | "deal";
  showFinance?: boolean;
  heading?: { eyebrow: string; title: string; sub: string };
  demoNote?: string;
  signOutNext?: "/tasks";
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const links = crmNavLinks({ role: session.role, showFinance });
  const eyebrow = heading?.eyebrow ?? "Event Technology · Sales";
  const title = heading?.title ?? "Sales CRM";
  const sub = heading?.sub ?? "AV pipeline, Lasso quotes, and follow-ups for the team.";

  return (
    <>
      {session.demo ? (
        <div className="demo-banner">
          {demoNote ?? "Sample CRM preview. Google sign-in is skipped while DEMO_MODE is on. Turn it off before the real site uses this."}
        </div>
      ) : null}
      <div className="shell crm-shell">
        <header className="top">
          <a className="brand" href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="FDC Event Technology" />
          </a>
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            <p className="sub">{sub}</p>
          </div>
          <div className="top-actions desktop-actions">
            <span className="who">
              {session.name} · {roleLabel(session.role)}
            </span>
            <Link className="ghost" href="/">
              Operations
            </Link>
            <ThemeChoice />
            <form action="/api/crm/auth/logout" method="post">
              {signOutNext ? <input type="hidden" name="next" value={signOutNext} /> : null}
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
              {session.name} · {roleLabel(session.role)}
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
              {signOutNext ? <input type="hidden" name="next" value={signOutNext} /> : null}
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
