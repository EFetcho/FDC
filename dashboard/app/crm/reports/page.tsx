import CrmFrame from "../../../components/crm/CrmFrame";
import Reports from "../../../components/crm/Reports";
import { requireCrmPage } from "../../../lib/crm/guard";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const { session, db, today } = await requireCrmPage();
  return (
    <CrmFrame session={session} current="reports">
      <Reports deals={db.deals} team={db.team} today={today} />
    </CrmFrame>
  );
}
