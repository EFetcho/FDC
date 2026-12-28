import type { Role } from "../crm/types";
import { accountGrant, isOwnerEmail } from "../permissions";
import { isWarehouseOnly } from "../warehouse/access";

/**
 * Cable packages are for Eric and AV/warehouse staff.
 * The shared warehouse kiosk cannot open them.
 * Sales-only accounts cannot open them.
 */
export function canOpenCables(input: { email: string; role: Role; source?: string; demo?: boolean }): boolean {
  if (input.source === "kiosk") return false;
  if (input.demo) return true;
  const email = input.email.trim().toLowerCase();
  if (!email) return false;
  const grant = accountGrant(email);
  if (grant) return grant.sections.includes("warehouse");
  if (isOwnerEmail(email)) return true;
  if (input.role === "WAREHOUSE" || input.role === "ADMIN") return true;
  if (input.role === "SALES") return false;
  return !isWarehouseOnly(input);
}

export function isCablesPath(pathname: string): boolean {
  return pathname === "/cables" || pathname.startsWith("/cables/") || pathname === "/api/cables" || pathname.startsWith("/api/cables/");
}
