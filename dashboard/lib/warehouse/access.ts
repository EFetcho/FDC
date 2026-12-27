import type { Role } from "../crm/types";
import { adminEmails } from "../crm/access";
import { canViewFinancials } from "../finance/access";
import { accountGrant } from "../permissions";

export function isOwnerEmail(email: string): boolean {
  return adminEmails().includes(email.trim().toLowerCase());
}

/** Warehouse crew, CRM admins, the owner emails (Eric), and listed warehouse accounts can open /warehouse. */
export function canOpenWarehouse(input: { email: string; role: Role; source?: string }): boolean {
  if (input.source === "kiosk") return true;
  const grant = accountGrant(input.email);
  if (grant) return grant.sections.includes("warehouse");
  if (input.role === "WAREHOUSE" || input.role === "ADMIN") return true;
  return isOwnerEmail(input.email);
}

/**
 * People who should not see the rest of the dashboard.
 * Warehouse crew who are not owner emails, and listed accounts that were not given CRM or operations.
 * An owner email keeps the rest of the dashboard even if the team role says Warehouse.
 */
export function isWarehouseOnly(input: { email: string; role: Role }): boolean {
  const grant = accountGrant(input.email);
  if (grant) return !grant.sections.includes("crm") && !grant.sections.includes("operations");
  return input.role === "WAREHOUSE" && !isOwnerEmail(input.email);
}

/** Where Google sign-in should land. Warehouse crew always go to the job list. */
export function landingPath(input: { email: string; role: Role }, requested?: string | null): "/warehouse" | "/tasks" | "/crm" {
  const grant = accountGrant(input.email);
  if (grant) {
    if (requested === "/tasks" && grant.sections.includes("tasks")) return "/tasks";
    if (requested === "/warehouse" && grant.sections.includes("warehouse")) return "/warehouse";
    if (requested === "/crm" && grant.sections.includes("crm")) return "/crm";
    if (grant.sections.includes("crm")) return "/crm";
    if (grant.sections.includes("warehouse")) return "/warehouse";
    if (grant.sections.includes("tasks")) return "/tasks";
    return "/warehouse";
  }
  if (isWarehouseOnly(input)) return "/warehouse";
  if (requested === "/warehouse" && canOpenWarehouse(input)) return "/warehouse";
  if (requested === "/tasks") return "/tasks";
  return "/crm";
}

/** Menu flags for the warehouse shell. Listed accounts see Warehouse and Tasks only. */
export function warehouseMenu(input: { email: string; role: Role; demo: boolean; source?: string }): {
  showOps: boolean;
  showFinance: boolean;
  showTasks: boolean;
  accountTitle?: string;
  signOutOps: boolean;
  quotes: boolean;
  kiosk: boolean;
} {
  if (input.source === "kiosk") {
    return {
      showOps: false,
      showFinance: false,
      showTasks: false,
      accountTitle: "Warehouse Kiosk",
      signOutOps: false,
      quotes: false,
      kiosk: true,
    };
  }
  const grant = accountGrant(input.email);
  const locked = Boolean(grant);
  const warehouseOnly = isWarehouseOnly(input);
  return {
    showOps: !locked && !warehouseOnly,
    showFinance: !locked && !warehouseOnly && canViewFinancials({ email: input.email, role: input.role, demo: input.demo }),
    showTasks: Boolean(grant?.sections.includes("tasks")),
    accountTitle: grant?.title,
    signOutOps: locked,
    // Listed accounts stay out of the rest of the dashboard. The job list Confirmed / All control does not use this flag.
    quotes: !locked,
    kiosk: false,
  };
}
