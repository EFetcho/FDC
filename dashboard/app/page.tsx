import { redirect } from "next/navigation";
import Dashboard from "../components/Dashboard";
import { currentSession } from "../lib/cookies";
import { resolveRole } from "../lib/crm/access";
import { loadCrm } from "../lib/crm/db";
import { loadDashboard } from "../lib/dashboard";
import { canViewFinancials } from "../lib/finance/access";
import { accountGrant, hasPermission, homePath, TASKS_NATIVE } from "../lib/permissions";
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
  const data = await loadDashboard(session);
  const showFinance = canViewFinancials({ email: session.email, role: "owner", demo: session.demo });
  const showNativeTasks = hasPermission({ email: session.email, role: "owner" }, TASKS_NATIVE);
  return <Dashboard initial={data} showFinance={showFinance} showNativeTasks={showNativeTasks} />;
}
