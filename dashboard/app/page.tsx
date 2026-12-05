import { redirect } from "next/navigation";
import Dashboard from "../components/Dashboard";
import { currentSession } from "../lib/cookies";
import { loadDashboard } from "../lib/dashboard";
import { canViewFinancials } from "../lib/finance/access";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await currentSession();
  if (!session || session.stage !== "full") redirect("/login");
  const data = await loadDashboard(session);
  const showFinance = canViewFinancials({ email: session.email, role: "owner", demo: session.demo });
  return <Dashboard initial={data} showFinance={showFinance} />;
}
