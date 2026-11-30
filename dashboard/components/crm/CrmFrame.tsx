import CrmChrome from "./CrmChrome";
import type { CrmSession } from "../../lib/crm/session";

export default function CrmFrame({
  session,
  current,
  children,
}: {
  session: CrmSession;
  current: "pipeline" | "reports" | "companies" | "settings" | "deal" | "activity";
  children: React.ReactNode;
}) {
  return (
    <CrmChrome session={{ name: session.name, role: session.role, demo: session.demo }} current={current}>
      {children}
    </CrmChrome>
  );
}
