import type { Role } from "../crm/types";

export type CrmNavLink = {
  id: "pipeline" | "reports" | "companies" | "tasks" | "financials" | "pl" | "activity" | "settings" | "warehouse";
  href: string;
  label: string;
};

/** Financials is the company books. Project P&L is separate and follows crm.pl.view. */
export function crmNavLinks(input: { role: Role; showFinance: boolean; showProjectPl?: boolean }): CrmNavLink[] {
  const links: CrmNavLink[] = [
    { id: "pipeline", href: "/crm", label: "Pipeline" },
    { id: "reports", href: "/crm/reports", label: "Reports" },
    { id: "companies", href: "/crm/companies", label: "Companies" },
    { id: "tasks", href: "/tasks", label: "Tasks" },
  ];
  if (input.showFinance) links.push({ id: "financials", href: "/financials", label: "Financials" });
  if (input.showProjectPl) links.push({ id: "pl", href: "/crm/pl", label: "Project P&L" });
  if (input.role === "ADMIN") {
    links.push({ id: "warehouse", href: "/warehouse", label: "Warehouse" });
    links.push({ id: "activity", href: "/crm/admin/activity", label: "Activity" });
    links.push({ id: "settings", href: "/crm/settings", label: "Settings" });
  }
  return links;
}
