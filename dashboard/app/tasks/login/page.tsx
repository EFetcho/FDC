import Link from "next/link";
import { redirect } from "next/navigation";
import ThemeToggle from "../../../components/ThemeToggle";
import { demoMode, sessionSecret } from "../../../lib/config";
import { allowedDomains } from "../../../lib/crm/access";
import { readTasksSession } from "../../../lib/tasks/guard";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  denied: "That Google account cannot open tasks.",
  google: "Google sign-in is not set up yet. Add the client id and secret, then try again.",
  oauth: "Google sign-in did not finish. Try again.",
  unverified: "That Google account email is not verified.",
  expired: "That sign-in attempt expired. Try again.",
};

export default async function TasksLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await readTasksSession()) redirect("/tasks");
  const params = await searchParams;
  const error = params.error ? ERRORS[params.error] : undefined;
  const demo = demoMode();
  const googleReady = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const domains = allowedDomains();
  const gaps: string[] = [];
  if (!demo && !googleReady) gaps.push("Google sign-in is not connected yet.");
  if (!sessionSecret()) gaps.push("The sign-in secret is missing. Add SESSION_SECRET.");

  return (
    <main className="auth-wrap">
      <div className="auth-frame">
        <div className="auth-bar">
          <span>FDC Event Technology</span>
          <ThemeToggle />
        </div>
        <section className="auth-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo" src="/brand/logo" alt="FDC Event Technology" />
          <h1>Tasks</h1>
          <p className="lead">
            The Slack lists, in one place. Sign in with Google. Accounts on {domains.map((domain) => `@${domain}`).join(" and ")} can enter. A finished operations dashboard sign-in also opens Tasks. Sales accounts can use the same Google sign-in as the CRM.
          </p>
          {error ? <p className="error">{error}</p> : null}
          {demo ? (
            <p className="warn">
              <strong>Sample preview is on.</strong> The buttons below open tasks without Google. Leave DEMO_MODE off on the real site.
            </p>
          ) : null}
          {gaps.length > 0 ? (
            <div className="note">
              <strong>Before sign-in will work</strong>
              <ul>
                {gaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="stack">
            {googleReady ? (
              <form action="/api/tasks/auth/google" method="get">
                <button className="google" type="submit">
                  Sign in with Google
                </button>
              </form>
            ) : null}
            {demo ? (
              <>
                <form action="/api/crm/auth/demo" method="post">
                  <input type="hidden" name="as" value="admin" />
                  <input type="hidden" name="next" value="/tasks" />
                  <button className="primary sample" type="submit">
                    Preview as Admin
                  </button>
                </form>
                <form action="/api/crm/auth/demo" method="post">
                  <input type="hidden" name="as" value="sales" />
                  <input type="hidden" name="next" value="/tasks" />
                  <button className="primary sample" type="submit">
                    Preview as Sales
                  </button>
                </form>
              </>
            ) : null}
          </div>
          <p className="note" style={{ marginTop: 14 }}>
            <Link href="/crm/login">Sales CRM sign-in</Link>
            {" · "}
            <Link href="/login">Operations dashboard</Link>
          </p>
        </section>
      </div>
    </main>
  );
}
