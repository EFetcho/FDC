import Link from "next/link";
import ThemeToggle from "../ThemeToggle";
import type { CrmSession } from "../../lib/crm/session";

const LINKS = [
  { id: "pipeline", href: "/crm", label: "Pipeline" },
  { id: "companies", href: "/crm/companies", label: "Companies" },
  { id: "settings", href: "/crm/settings", label: "Settings" },
] as const;

export default function CrmFrame({
  session,
  current,
  children,
}: {
  session: CrmSession;
  current: "pipeline" | "companies" | "settings" | "deal";
  children: React.ReactNode;
}) {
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
          <div className="top-actions">
            <span className="who">
              {session.name} · {session.role === "ADMIN" ? "Admin" : "Sales"}
            </span>
            <Link className="ghost" href="/">
              Operations
            </Link>
            <ThemeToggle />
            <form action="/api/crm/auth/logout" method="post">
              <button className="ghost" type="submit">
                Sign out
              </button>
            </form>
          </div>
        </header>
        <nav className="crm-nav" aria-label="CRM">
          {LINKS.filter((link) => link.id !== "settings" || session.role === "ADMIN").map((link) => (
            <Link key={link.id} href={link.href} aria-current={current === link.id ? "page" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </>
  );
}
