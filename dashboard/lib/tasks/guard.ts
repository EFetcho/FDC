import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import { loadTeam } from "../crm/db";
import { readCrmSession, type CrmSession } from "../crm/session";
import { UserFacingError } from "../errors";
import { grantAllows, homePath } from "../permissions";
import { dateKey } from "../time";
import {
  crmSessionMayOpenTasks,
  needsOperationsSession,
  operationsSessionMayOpenTasks,
  resolveTasksAccess,
} from "./access";

async function tasksSession(): Promise<CrmSession | null> {
  const ops = await currentSession();
  const crm = await readCrmSession();
  let team: Awaited<ReturnType<typeof loadTeam>> = [];
  if (ops && operationsSessionMayOpenTasks(ops) && !needsOperationsSession(ops.email) && !crmSessionMayOpenTasks(crm)) {
    try {
      team = await loadTeam();
    } catch {
      team = [];
    }
  }
  return resolveTasksAccess({ crm, ops, team });
}

export async function readTasksSession(): Promise<CrmSession | null> {
  return tasksSession();
}

export async function requireTasksPage(): Promise<{ session: CrmSession; today: string }> {
  const ops = await currentSession();
  if (ops && needsOperationsSession(ops.email)) {
    if (ops.stage !== "full") redirect("/login");
    if (!grantAllows(ops.email, "tasks")) redirect(homePath(ops.email));
  }
  const session = await tasksSession();
  if (!session) {
    if (ops && needsOperationsSession(ops.email)) redirect("/login");
    const crm = await readCrmSession();
    if (crm && needsOperationsSession(crm.email)) redirect("/login");
    redirect("/tasks/login");
  }
  return { session, today: dateKey(new Date()) };
}

export async function requireTasksApi(): Promise<{ session: CrmSession; today: string }> {
  const ops = await currentSession();
  if (ops && needsOperationsSession(ops.email)) {
    if (ops.stage !== "full") throw new UserFacingError("Sign in required.", 401);
    if (!grantAllows(ops.email, "tasks")) throw new UserFacingError("This account can't open tasks.", 403);
  }
  const session = await tasksSession();
  if (!session) {
    const crm = await readCrmSession();
    if (crm && needsOperationsSession(crm.email)) throw new UserFacingError("Sign in with Google first.", 403);
    throw new UserFacingError("Sign in required.", 401);
  }
  return { session, today: dateKey(new Date()) };
}
