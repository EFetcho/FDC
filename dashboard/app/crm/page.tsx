import CrmFrame from "../../components/crm/CrmFrame";
import Pipeline from "../../components/crm/Pipeline";
import { requireCrmPage } from "../../lib/crm/guard";
import { snapshot } from "../../lib/crm/view";

export const dynamic = "force-dynamic";

export default async function CrmHomePage() {
  const { session, db, today } = await requireCrmPage();
  const data = snapshot(db, today);
  return (
    <CrmFrame session={session} current="pipeline">
      <Pipeline initial={{ today, deals: data.deals, companies: data.companies, contacts: data.contacts, team: data.team }} />
    </CrmFrame>
  );
}
