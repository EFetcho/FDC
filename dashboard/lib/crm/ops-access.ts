import { accountGrant, grantAllows } from "../permissions";
import type { Session } from "../types";
import { isWarehouseOnly } from "../warehouse/access";
import { crmEmailAllowed, resolveRole } from "./access";
import type { CrmSession } from "./session";
import type { TeamMember } from "./types";

/**
 * A finished operations Google session may open the CRM only when that same
 * account could sign in at /crm/login. Listed warehouse accounts stay out.
 */
export function operationsSessionMayEnterCrm(
  ops: Pick<Session, "email" | "stage"> | null,
): boolean {
  if (!ops || ops.stage !== "full") return false;
  if (!crmEmailAllowed(ops.email)) return false;
  const grant = accountGrant(ops.email);
  if (grant && !grant.sections.includes("crm")) return false;
  return true;
}

/** CRM identity for an operations sign-in. Role comes from the CRM team, same as a CRM cookie. */
export function crmSessionFromOperations(
  ops: Pick<Session, "email" | "name" | "demo" | "exp">,
  team: TeamMember[],
): CrmSession {
  const email = ops.email.trim().toLowerCase();
  const grant = accountGrant(email);
  const role = grant && !grant.sections.includes("crm") ? "WAREHOUSE" : resolveRole(email, team);
  return {
    email,
    name: ops.name,
    role,
    demo: ops.demo,
    exp: ops.exp,
  };
}

/** Existing CRM page and API checks: listed accounts without CRM, and warehouse-only roles. */
export function crmSessionCanOpenCrm(session: CrmSession | null): boolean {
  if (!session) return false;
  if (accountGrant(session.email) && !grantAllows(session.email, "crm")) return false;
  if (isWarehouseOnly(session)) return false;
  return true;
}

/**
 * Prefer a standalone CRM cookie. Fall back to a finished operations session
 * only when that Google account is allowed to use the CRM.
 */
export function resolveCrmAccess(input: {
  crm: CrmSession | null;
  ops: Session | null;
  team: TeamMember[];
}): CrmSession | null {
  if (input.crm) return input.crm;
  if (!input.ops || !operationsSessionMayEnterCrm(input.ops)) return null;
  return crmSessionFromOperations(input.ops, input.team);
}
