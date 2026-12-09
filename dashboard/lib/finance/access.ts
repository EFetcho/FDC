import { demoMode } from "../config";
import { adminEmails } from "../crm/access";
import type { Role } from "../crm/types";
import { accountGrant, grantAllows } from "../permissions";

/** Ops sessions have no CRM role. "owner" means the operations sign-in. */
export type FinanceRole = Role | "owner";

export type FinanceViewer = {
  email: string;
  role: FinanceRole;
  demo?: boolean;
};

const DEMO_PREVIEW = "demo@fdcav.com";

export function isFinanceOwner(email: string): boolean {
  return adminEmails().includes(email.trim().toLowerCase());
}

/**
 * Company books are for the owner emails (Eric, unless CRM_ADMIN_EMAILS is set).
 * A CRM team role of Admin does not grant access. A Sales role does not remove an owner email.
 * The sample preview on the operations dashboard is allowed only while DEMO_MODE is on.
 */
export function canViewFinancials(viewer: FinanceViewer): boolean {
  if (accountGrant(viewer.email) && !grantAllows(viewer.email, "finance")) return false;
  if (viewer.role === "owner" && viewer.demo && demoMode() && viewer.email.trim().toLowerCase() === DEMO_PREVIEW) {
    return true;
  }
  return isFinanceOwner(viewer.email);
}

export function financeHttpStatus(viewer: FinanceViewer | null): 200 | 401 | 403 {
  if (!viewer) return 401;
  return canViewFinancials(viewer) ? 200 : 403;
}

export function financeDenialPath(source: "crm" | "ops"): "/crm" | "/" {
  return source === "crm" ? "/crm" : "/";
}
