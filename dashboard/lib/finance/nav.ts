import type { Role } from "../crm/types";

export type CrmNavLink = {
  id: "pipeline" | "reports" | "companies" | "tasks" | "financials" | "activity" | "settings" | "warehouse";
  href: string;
  label: string;
};

/** Financials is separate from the CRM admin pages. Pass showFinance from the server. */
export function crmNavLinks(input: { role: Role; showFinance: boolean }): CrmNavLink[] {
  const links: CrmNavLink[] = [
    { id: "pipeline", href: "/crm", label: "Pipeline" },
    { id: "reports", href: "/crm/reports", label: "Reports" },
    { id: "companies", href: "/crm/companies", label: "Companies" },
    { id: "tasks", href: "/tasks", label: "Tasks" },
  ];
  if (input.showFinance) links.push({ id: "financials", href: "/financials", label: "Financials" });
  if (input.role === "ADMIN") {
    links.push({ id: "warehouse", href: "/warehouse", label: "Warehouse" });
    links.push({ id: "activity", href: "/crm/admin/activity", label: "Activity" });
    links.push({ id: "settings", href: "/crm/settings", label: "Settings" });
  }
  return links;
}
