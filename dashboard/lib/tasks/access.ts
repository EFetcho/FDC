import { accountGrant, grantAllows, keepsCrmSignIn } from "../permissions";
import { operationsSessionMayEnterCrm, crmSessionFromOperations } from "../crm/ops-access";
import type { CrmSession } from "../crm/session";
import type { Session } from "../types";
import type { TeamMember } from "../crm/types";

/** Listed warehouse accounts need the operations Google session. A CRM cookie alone is not enough. */
export function needsOperationsSession(email: string): boolean {
  return Boolean(accountGrant(email) && !keepsCrmSignIn(email));
}

/** A CRM cookie may open Tasks when that account is allowed, and is not a warehouse-only grant. */
export function crmSessionMayOpenTasks(session: Pick<CrmSession, "email"> | null): boolean {
  if (!session) return false;
  if (needsOperationsSession(session.email)) return false;
  if (accountGrant(session.email) && !grantAllows(session.email, "tasks")) return false;
  return true;
}

/**
 * A finished operations Google session may open Tasks without a second CRM sign-in.
 * Warehouse and Tasks grants keep using that operations session.
 * Everyone else uses the same rule the CRM already uses for a shared operations sign-in.
 * Tasks reads Slack with the bot token, so this does not need another Google scope.
 */
export function operationsSessionMayOpenTasks(
  ops: Pick<Session, "email" | "stage" | "demo"> | null,
): boolean {
  if (!ops || ops.stage !== "full") return false;
  if (needsOperationsSession(ops.email)) return grantAllows(ops.email, "tasks");
  return operationsSessionMayEnterCrm(ops);
}

export function tasksSessionFromOperations(
  ops: Pick<Session, "email" | "name" | "demo" | "exp">,
  team: TeamMember[],
): CrmSession {
  if (needsOperationsSession(ops.email)) {
    return {
      email: ops.email,
      name: ops.name || accountGrant(ops.email)?.name || ops.email,
      role: "WAREHOUSE",
      demo: ops.demo,
      exp: ops.exp,
    };
  }
  return crmSessionFromOperations(ops, team);
}

/**
 * Prefer a CRM cookie when it can open Tasks. Otherwise reuse a finished operations session.
 * Listed warehouse accounts still need that operations session.
 */
export function resolveTasksAccess(input: {
  crm: CrmSession | null;
  ops: Session | null;
  team: TeamMember[];
}): CrmSession | null {
  if (input.ops && needsOperationsSession(input.ops.email)) {
    if (!operationsSessionMayOpenTasks(input.ops)) return null;
    return tasksSessionFromOperations(input.ops, input.team);
  }
  if (crmSessionMayOpenTasks(input.crm)) return input.crm;
  if (!operationsSessionMayOpenTasks(input.ops) || !input.ops) return null;
  return tasksSessionFromOperations(input.ops, input.team);
}
