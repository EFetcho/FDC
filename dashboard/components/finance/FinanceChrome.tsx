import Link from "next/link";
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
        <header className="top">
          <a className="brand" href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="FDC Event Technology" />
          </a>
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            {sub ? <p className="sub">{sub}</p> : null}
          </div>
          <div className="top-actions">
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
        </header>
        {children}
      </div>
    </>
  );
}
