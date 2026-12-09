import Link from "next/link";
import ThemeToggle from "../ThemeToggle";

export default function FinanceChrome({
  email,
  demo,
  children,
}: {
  email: string;
  demo: boolean;
  children: React.ReactNode;
}) {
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
            <p className="eyebrow">Company</p>
            <h1>Financials</h1>
            <p className="sub">Emergency Services, Vinyl Co, and Event Technology.</p>
          </div>
          <div className="top-actions">
            <span className="who">{email}</span>
            <Link className="ghost" href="/">
              Operations
            </Link>
            <Link className="ghost" href="/crm">
              Sales CRM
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
