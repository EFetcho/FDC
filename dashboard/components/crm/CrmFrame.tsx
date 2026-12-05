import CrmChrome from "./CrmChrome";
import { canViewFinancials } from "../../lib/finance/access";
import type { CrmSession } from "../../lib/crm/session";

export default function CrmFrame({
  session,
  current,
  heading,
  children,
}: {
  session: CrmSession;
  current: "pipeline" | "reports" | "companies" | "settings" | "deal" | "activity" | "financials";
  heading?: { eyebrow: string; title: string; sub: string };
  children: React.ReactNode;
}) {
  return (
    <CrmChrome
      session={{ name: session.name, role: session.role, demo: session.demo }}
      current={current}
      showFinance={canViewFinancials({ email: session.email, role: session.role, demo: session.demo })}
      heading={heading}
    >
      {children}
    </CrmChrome>
  );
}
