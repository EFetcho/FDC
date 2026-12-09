import { redirect } from "next/navigation";
import CrmFrame from "../../components/crm/CrmFrame";
import FinanceChrome from "../../components/finance/FinanceChrome";
import Financials from "../../components/finance/Financials";
import { canViewFinancials, financeDenialPath } from "../../lib/finance/access";
import { accountGrant, homePath } from "../../lib/permissions";
import { isWarehouseOnly } from "../../lib/warehouse/access";
import { financePrincipal } from "../../lib/finance/guard";
import { loadFinance } from "../../lib/finance/snapshot";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Financials · FDC",
  description: "Company and division financials for First Due Communications",
  robots: { index: false, follow: false },
};

const HEADING = {
  eyebrow: "Company",
  title: "Financials",
  sub: "Emergency Services, Vinyl Co, and Event Technology.",
};

export default async function FinancialsPage() {
  const principal = await financePrincipal();
  if (!principal) redirect("/login");
  if (accountGrant(principal.email)) redirect(homePath(principal.email));
  if (principal.role !== "owner" && isWarehouseOnly({ email: principal.email, role: principal.role })) redirect("/warehouse");
  if (!canViewFinancials(principal)) redirect(financeDenialPath(principal.source));

  const loaded = await loadFinance();
  const board = <Financials loaded={loaded} />;

  if (principal.crm) {
    return (
      <CrmFrame session={principal.crm} current="financials" heading={HEADING}>
        {board}
      </CrmFrame>
    );
  }

  return (
    <FinanceChrome email={principal.email} demo={principal.demo}>
      {board}
    </FinanceChrome>
  );
}
