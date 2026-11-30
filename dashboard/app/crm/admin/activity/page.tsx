import { redirect } from "next/navigation";
import ActivityLog from "../../../../components/crm/ActivityLog";
import CrmFrame from "../../../../components/crm/CrmFrame";
import { requireCrmPage } from "../../../../lib/crm/guard";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const { session, db, today } = await requireCrmPage();
  if (session.role !== "ADMIN") redirect("/crm");
  return (
    <CrmFrame session={session} current="activity">
      <ActivityLog audit={db.audit} presence={db.presence} team={db.team} today={today} />
    </CrmFrame>
  );
}
