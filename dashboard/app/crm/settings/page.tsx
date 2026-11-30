import { redirect } from "next/navigation";
import CrmFrame from "../../../components/crm/CrmFrame";
import SettingsPanel from "../../../components/crm/SettingsPanel";
import { adminEmails, allowedDomains, extraAllowedEmails } from "../../../lib/crm/access";
import { requireCrmPage } from "../../../lib/crm/guard";
import { reminderPayload, slackConfigured } from "../../../lib/crm/slack";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { session, db, today } = await requireCrmPage();
  if (session.role !== "ADMIN") redirect("/crm");
  const preview = reminderPayload(db, today, { test: true, now: new Date() });
  return (
    <CrmFrame session={session} current="settings">
      <SettingsPanel
        team={db.team}
        domains={allowedDomains()}
        extraEmails={extraAllowedEmails()}
        admins={adminEmails()}
        slack={slackConfigured()}
        preview={{ text: preview.text, blocks: preview.blocks }}
        demo={session.demo}
      />
    </CrmFrame>
  );
}
