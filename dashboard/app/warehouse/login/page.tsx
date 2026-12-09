import Link from "next/link";
import { redirect } from "next/navigation";
import ThemeToggle from "../../../components/ThemeToggle";
import { demoMode, sessionSecret } from "../../../lib/config";
import { allowedDomains } from "../../../lib/crm/access";
import { currentSession } from "../../../lib/cookies";
import { accountGrant } from "../../../lib/permissions";
import { canOpenWarehouse } from "../../../lib/warehouse/access";
import { readWarehouseViewer } from "../../../lib/warehouse/guard";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  denied: "That Google account cannot open the warehouse.",
  google: "Google sign-in is not set up yet. Add the client id and secret, then try again.",
  oauth: "Google sign-in did not finish. Try again.",
  unverified: "That Google account’s email is not verified.",
  expired: "That sign-in attempt expired. Try again.",
};

export default async function WarehouseLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const viewer = await readWarehouseViewer();
  if (viewer && canOpenWarehouse(viewer)) {
    if (accountGrant(viewer.email)) {
      const ops = await currentSession();
      if (ops?.stage === "full" && ops.email.toLowerCase() === viewer.email.toLowerCase()) redirect("/warehouse");
    } else {
      redirect("/warehouse");
    }
  }
  if (viewer?.role === "SALES" && !accountGrant(viewer.email)) redirect("/crm");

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
          <h1>Warehouse</h1>
          <p className="lead">
            Jobs, pulls, returns, and RFID tags. Sign in with Google. Accounts on {domains.map((domain) => `@${domain}`).join(" and ")} can enter. An admin sets the Warehouse role on CRM Settings.
          </p>
          {error ? <p className="error">{error}</p> : null}
          {demo ? (
            <p className="warn">
              <strong>Sample preview is on.</strong> The buttons below skip Google. Leave DEMO_MODE off on the real site.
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
              <a className="google" href="/api/crm/auth/google?next=/warehouse">
                Sign in with Google
              </a>
            ) : null}
            {demo ? (
              <>
                <form action="/api/crm/auth/demo" method="post">
                  <input type="hidden" name="as" value="warehouse" />
                  <input type="hidden" name="next" value="/warehouse" />
                  <button className="primary sample" type="submit">Preview as Warehouse</button>
                </form>
                <form action="/api/crm/auth/demo" method="post">
                  <input type="hidden" name="as" value="admin" />
                  <input type="hidden" name="next" value="/warehouse" />
                  <button className="primary sample" type="submit">Preview as Admin</button>
                </form>
              </>
            ) : null}
          </div>
          <p className="note" style={{ marginTop: 14 }}>
            Same Google sign-in as the sales CRM. Warehouse crew do not use the authenticator. nix@firstduecom.com and ochoa@fdcav.com continue to the authenticator and then see Warehouse and Tasks only. <Link href="/crm/login">Sales CRM</Link>
          </p>
        </section>
      </div>
    </main>
  );
}
