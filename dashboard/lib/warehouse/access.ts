import type { Role } from "../crm/types";
import { adminEmails } from "../crm/access";

export function isOwnerEmail(email: string): boolean {
  return adminEmails().includes(email.trim().toLowerCase());
}

/** Warehouse crew, CRM admins, and the owner emails (Eric) can open /warehouse. */
export function canOpenWarehouse(input: { email: string; role: Role }): boolean {
  if (input.role === "WAREHOUSE" || input.role === "ADMIN") return true;
  return isOwnerEmail(input.email);
}

/**
 * Warehouse crew who are not owner emails. They can sign in and use /warehouse only.
 * An owner email keeps the rest of the dashboard even if the team role says Warehouse.
 */
export function isWarehouseOnly(input: { email: string; role: Role }): boolean {
  return input.role === "WAREHOUSE" && !isOwnerEmail(input.email);
}

/** Where Google sign-in should land. Warehouse crew always go to the job list. */
export function landingPath(input: { email: string; role: Role }, requested?: string | null): "/warehouse" | "/tasks" | "/crm" {
  if (isWarehouseOnly(input)) return "/warehouse";
  if (requested === "/warehouse" && canOpenWarehouse(input)) return "/warehouse";
  if (requested === "/tasks") return "/tasks";
  return "/crm";
}
