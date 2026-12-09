import CrmChrome from "./CrmChrome";
import { canViewFinancials } from "../../lib/finance/access";
import { accountGrant } from "../../lib/permissions";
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
  current: "pipeline" | "reports" | "companies" | "settings" | "deal" | "activity" | "financials" | "tasks";
  heading?: { eyebrow: string; title: string; sub: string };
  demoNote?: string;
  signOutNext?: "/tasks";
  children: React.ReactNode;
}) {
  const grant = accountGrant(session.email);
  return (
    <CrmChrome
      session={{ name: session.name, role: session.role, demo: session.demo }}
      current={current}
      showFinance={!grant && canViewFinancials({ email: session.email, role: session.role, demo: session.demo })}
      heading={heading}
      demoNote={demoNote}
      signOutNext={signOutNext}
      limited={Boolean(grant)}
      accountTitle={grant?.title}
    >
      {children}
    </CrmChrome>
  );
}
