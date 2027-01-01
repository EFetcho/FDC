import { redirect } from "next/navigation";
import Dashboard from "../components/Dashboard";
import { currentSession } from "../lib/cookies";
import { resolveRole } from "../lib/crm/access";
import { loadCrm } from "../lib/crm/db";
import { loadCachedDashboard } from "../lib/dashboard";
import { canViewFinancials } from "../lib/finance/access";
import { accountGrant, canViewWebsiteStats, homePath } from "../lib/permissions";
import { isWarehouseOnly } from "../lib/warehouse/access";

export const dynamic = "force-dynamic";

export default async function HomePage() {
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
  const data = await loadCachedDashboard(session);
  const showFinance = canViewFinancials({ email: session.email, role: "owner", demo: session.demo });
  const showWebsiteStats = canViewWebsiteStats(session.email);
  return <Dashboard initial={data} showFinance={showFinance} showWebsiteStats={showWebsiteStats} />;
}
