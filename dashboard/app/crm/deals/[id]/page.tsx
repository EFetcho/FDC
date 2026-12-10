import { notFound } from "next/navigation";
import CrmFrame from "../../../../components/crm/CrmFrame";
import DealDetail from "../../../../components/crm/DealDetail";
import ProjectPlCard from "../../../../components/crm/ProjectPlCard";
import { requireCrmPage } from "../../../../lib/crm/guard";
import { loadProjectPlForDeal } from "../../../../lib/crm/pl-store";
import { canViewProjectPl } from "../../../../lib/permissions";
import { presentDeal } from "../../../../lib/crm/view";

export const dynamic = "force-dynamic";

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, db, today } = await requireCrmPage();
  const deal = db.deals.find((item) => item.id === id);
  if (!deal) notFound();
  const showPl = canViewProjectPl({ email: session.email, role: session.role });
  const pl = showPl ? await loadProjectPlForDeal(deal.lassoUrl) : null;
  return (
    <CrmFrame session={session} current="deal">
      <DealDetail
        initial={presentDeal(db, deal, today)}
        companies={db.companies}
        contacts={db.contacts}
        team={db.team}
        today={today}
        me={{ name: session.name, email: session.email }}
        aside={showPl && pl ? <ProjectPlCard state={pl} /> : null}
      />
    </CrmFrame>
  );
}
