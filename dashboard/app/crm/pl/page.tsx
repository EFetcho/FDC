import { redirect } from "next/navigation";
import CrmFrame from "../../../components/crm/CrmFrame";
import FinanceChrome from "../../../components/finance/FinanceChrome";
import ProjectPlBoard from "../../../components/crm/ProjectPlBoard";
import { financeDenialPath } from "../../../lib/finance/access";
import { financePrincipal } from "../../../lib/finance/guard";
import { loadDealIdsByLassoEvent, loadProjectPlIndex, projectPlShowNames } from "../../../lib/crm/pl-store";
import { loadNeedsRouting } from "../../../lib/crm/needs-routing-store";
import { canManageProjectPl, canViewProjectPl, accountGrant, homePath } from "../../../lib/permissions";
import { isWarehouseOnly } from "../../../lib/warehouse/access";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Project P&L · FDC",
  description: "Per-project profit and loss for FDC Event Technology",
  robots: { index: false, follow: false },
};

const HEADING = {
  eyebrow: "Event Technology",
  title: "Project P&L",
  sub: "Contracted revenue, direct costs, payroll, and house overhead by Lasso event.",
};

export default async function ProjectPlPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const principal = await financePrincipal();
  if (!principal) redirect("/crm/login");
  const subject = { email: principal.email, role: principal.role };
  if (!canViewProjectPl(subject)) {
    if (accountGrant(principal.email)) redirect(homePath(principal.email));
    if (principal.role !== "owner" && isWarehouseOnly({ email: principal.email, role: principal.role })) redirect("/warehouse");
    redirect(financeDenialPath(principal.source));
  }

  const canManage = canManageProjectPl(subject);
  const params = await searchParams;
  const [loaded, links] = await Promise.all([loadProjectPlIndex(), loadDealIdsByLassoEvent()]);
  const shows = loaded.status === "ready" ? projectPlShowNames(loaded.index) : [];
  const routing = canManage
    ? await loadNeedsRouting(principal.email, shows)
    : { status: "ready" as const, pending: [], count: 0, shows: [] };

  const deals: Record<string, { id: string; eventName: string }[]> = {};
  for (const [id, list] of links) deals[id] = list;

  let body: React.ReactNode;
  if (loaded.status === "error") {
    body = (
      <section className="card">
        <header>
          <h2>Project P&L could not be read</h2>
          <p>{loaded.message}</p>
        </header>
      </section>
    );
  } else if ((loaded.status === "empty" || loaded.index.events.length === 0) && !canManage) {
    body = (
      <section className="card">
        <header>
          <h2>Project P&L</h2>
        </header>
        <p>No P&L data yet</p>
      </section>
    );
  } else {
    body = (
      <ProjectPlBoard
        events={loaded.status === "ready" ? loaded.index.events : []}
        deals={deals}
        canManage={canManage}
        initialTab={canManage && params.tab === "routing" ? "routing" : "pl"}
        routing={{
          pending: routing.status === "ready" ? routing.pending : [],
          shows: routing.status === "ready" ? routing.shows : shows,
          error: routing.status === "error" ? routing.message : undefined,
        }}
      />
    );
  }

  if (principal.crm) {
    return (
      <CrmFrame session={principal.crm} current="pl" heading={HEADING}>
        {body}
      </CrmFrame>
    );
  }
  return (
    <FinanceChrome email={principal.email} demo={principal.demo} heading={HEADING}>
      {body}
    </FinanceChrome>
  );
}
