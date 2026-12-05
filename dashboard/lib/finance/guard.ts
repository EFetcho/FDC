import { currentSession } from "../cookies";
import { readCrmSession, type CrmSession } from "../crm/session";
import { canViewFinancials, type FinanceRole } from "./access";

export type FinancePrincipal = {
  email: string;
  name: string;
  role: FinanceRole;
  demo: boolean;
  source: "crm" | "ops";
  crm: CrmSession | null;
};

export async function financePrincipal(): Promise<FinancePrincipal | null> {
  const crm = await readCrmSession();
  if (crm) {
    return { email: crm.email, name: crm.name, role: crm.role, demo: crm.demo, source: "crm", crm };
  }
  const ops = await currentSession();
  if (ops?.stage === "full") {
    return { email: ops.email, name: ops.name, role: "owner", demo: ops.demo, source: "ops", crm: null };
  }
  return null;
}

export async function requireFinanceViewer(): Promise<FinancePrincipal | "deny" | "none"> {
  const principal = await financePrincipal();
  if (!principal) return "none";
  if (!canViewFinancials(principal)) return "deny";
  return principal;
}
