import { notFound } from "next/navigation";
import CrmFrame from "../../../../components/crm/CrmFrame";
import DealDetail from "../../../../components/crm/DealDetail";
import { requireCrmPage } from "../../../../lib/crm/guard";
import { presentDeal } from "../../../../lib/crm/view";

export const dynamic = "force-dynamic";

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, db, today } = await requireCrmPage();
  const deal = db.deals.find((item) => item.id === id);
  if (!deal) notFound();
  return (
    <CrmFrame session={session} current="deal">
      <DealDetail
        initial={presentDeal(db, deal, today)}
        companies={db.companies}
        contacts={db.contacts}
        team={db.team}
        today={today}
        me={{ name: session.name, email: session.email }}
      />
    </CrmFrame>
  );
}
