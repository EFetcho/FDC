import CrmChrome from "./CrmChrome";
import { canViewFinancials } from "../../lib/finance/access";
import { accountGrant, canViewProjectPl } from "../../lib/permissions";
import type { CrmSession } from "../../lib/crm/session";

export default function CrmFrame({
  session,
  current,
  heading,
  demoNote,
  signOutNext,
  children,
}: {
  session: CrmSession;
  current: "pipeline" | "reports" | "companies" | "settings" | "deal" | "activity" | "financials" | "tasks" | "pl";
  heading?: { eyebrow: string; title: string; sub?: string };
  demoNote?: string;
  signOutNext?: "/tasks";
  children: React.ReactNode;
}) {
  const grant = accountGrant(session.email);
  const crew = Boolean(grant && !grant.sections.includes("crm"));
  return (
    <CrmChrome
      session={{ name: session.name, role: session.role, demo: session.demo }}
      current={current}
      showFinance={canViewFinancials({ email: session.email, role: session.role, demo: session.demo })}
      showProjectPl={canViewProjectPl({ email: session.email, role: session.role })}
      heading={heading}
      demoNote={demoNote}
      signOutNext={signOutNext}
      limited={crew}
      accountTitle={crew ? grant?.title : undefined}
    >
      {children}
    </CrmChrome>
  );
}
