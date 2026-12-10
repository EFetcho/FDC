import { redirect } from "next/navigation";
import CrmFrame from "../../../components/crm/CrmFrame";
import FinanceChrome from "../../../components/finance/FinanceChrome";
import ProjectPlTable, { type ProjectPlTableRow } from "../../../components/crm/ProjectPlTable";
import { financeDenialPath } from "../../../lib/finance/access";
import { financePrincipal } from "../../../lib/finance/guard";
import { formatEventWhen } from "../../../lib/crm/format";
import { loadDealIdsByLassoEvent, loadProjectPlIndex } from "../../../lib/crm/pl-store";
import { canViewProjectPl, accountGrant, homePath } from "../../../lib/permissions";
import { rollupTotals } from "../../../lib/crm/pl";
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
  sub: "Contracted revenue, direct costs, and in-house payroll by Lasso event.",
};

export default async function ProjectPlPage() {
  const principal = await financePrincipal();
  if (!principal) redirect("/crm/login");
  if (!canViewProjectPl({ email: principal.email, role: principal.role })) {
    if (accountGrant(principal.email)) redirect(homePath(principal.email));
    if (principal.role !== "owner" && isWarehouseOnly({ email: principal.email, role: principal.role })) redirect("/warehouse");
    redirect(financeDenialPath(principal.source));
  }

  const [loaded, links] = await Promise.all([loadProjectPlIndex(), loadDealIdsByLassoEvent()]);
  const body = <Board loaded={loaded} links={links} />;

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

function Board({
  loaded,
  links,
}: {
  loaded: Awaited<ReturnType<typeof loadProjectPlIndex>>;
  links: Map<string, string>;
}) {
  if (loaded.status === "error") {
    return (
      <section className="card">
        <header>
          <h2>Project P&L could not be read</h2>
          <p>{loaded.message}</p>
        </header>
      </section>
    );
  }
  if (loaded.status === "empty" || loaded.index.events.length === 0) {
    return (
      <section className="card">
        <header>
          <h2>Project P&L</h2>
        </header>
        <p>No P&L data yet</p>
      </section>
    );
  }

  const rows: ProjectPlTableRow[] = loaded.index.events.map((row) => {
    const dealId = links.get(row.lassoEventId);
    return {
      lassoEventId: row.lassoEventId,
      eventName: row.eventName,
      lassoCode: row.lassoCode,
      client: row.client,
      startDate: row.startDate,
      dateLabel: formatEventWhen(row.startDate, row.endDate),
      revenue: row.revenue,
      directCosts: row.directCosts,
      grossProfit: row.grossProfit,
      marginPct: row.marginPct,
      netAfterPayroll: row.netAfterPayroll,
      costCoverage: row.costCoverage,
      status: row.status,
      dealHref: dealId ? `/crm/deals/${dealId}` : null,
    };
  });

  return (
    <section className="card">
      <header>
        <h2>Projects</h2>
        <p>
          Revenue is contracted, before tax. Gross profit is that revenue minus direct costs. In-house payroll is one total per project and is not part of direct costs.
        </p>
      </header>
      <ProjectPlTable rows={rows} totals={rollupTotals(loaded.index.events)} />
    </section>
  );
}
