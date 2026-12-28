import { redirect } from "next/navigation";
import WebsiteStats from "../../components/WebsiteStats";
import { currentSession } from "../../lib/cookies";
import { resolveRole } from "../../lib/crm/access";
import { loadCrm } from "../../lib/crm/db";
import { canViewFinancials } from "../../lib/finance/access";
import { accountGrant, canViewWebsiteStats, homePath } from "../../lib/permissions";
import { isWarehouseOnly } from "../../lib/warehouse/access";
import { loadWebsiteTrafficBundle } from "../../lib/website-traffic";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Website Stats · FDC",
  description: "Website traffic for FDC Event Technology and FDC Emergency Vinyl Co",
  robots: { index: false, follow: false },
};

export default async function WebsitesPage() {
  const session = await currentSession();
  if (!session || session.stage !== "full") redirect("/login");
  if (accountGrant(session.email)) redirect(homePath(session.email));
  let warehouseOnly = false;
  try {
    const db = await loadCrm();
    warehouseOnly = isWarehouseOnly({ email: session.email, role: resolveRole(session.email, db.team) });
  } catch {
    warehouseOnly = false;
  }
  if (warehouseOnly) redirect("/warehouse");
  if (!canViewWebsiteStats(session.email)) redirect("/");

  const bundle = await loadWebsiteTrafficBundle();
  const showFinance = canViewFinancials({ email: session.email, role: "owner", demo: session.demo });
  return (
    <WebsiteStats
      email={session.email}
      demo={session.demo}
      snapshot={bundle.snapshot}
      fdcemergency={bundle.fdcemergency}
      showFinance={showFinance}
    />
  );
}
