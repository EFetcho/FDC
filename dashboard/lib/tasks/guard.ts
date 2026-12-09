import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import { readCrmSession, type CrmSession } from "../crm/session";
import { UserFacingError } from "../errors";
import { accountGrant, grantAllows, homePath, keepsCrmSignIn } from "../permissions";
import { dateKey } from "../time";

function needsAuthenticator(email: string): boolean {
  return Boolean(accountGrant(email) && !keepsCrmSignIn(email));
}

async function tasksSession(): Promise<CrmSession | null> {
  const ops = await currentSession();
  if (ops?.stage === "full" && needsAuthenticator(ops.email) && grantAllows(ops.email, "tasks")) {
    return {
      email: ops.email,
      name: ops.name || accountGrant(ops.email)?.name || ops.email,
      role: "WAREHOUSE",
      demo: ops.demo,
      exp: ops.exp,
    };
  }
  const session = await readCrmSession();
  if (!session) return null;
  if (needsAuthenticator(session.email)) return null;
  if (accountGrant(session.email) && !grantAllows(session.email, "tasks")) return null;
  return session;
}

export async function requireTasksPage(): Promise<{ session: CrmSession; today: string }> {
  const ops = await currentSession();
  if (ops && needsAuthenticator(ops.email)) {
    if (ops.stage === "pending" || ops.stage === "codes") redirect("/enroll");
    if (ops.stage === "verify") redirect("/verify");
    if (ops.stage !== "full") redirect("/login");
    if (!grantAllows(ops.email, "tasks")) redirect(homePath(ops.email));
  }
  const session = await tasksSession();
  if (!session) {
    if (ops && needsAuthenticator(ops.email)) redirect("/login");
    const crm = await readCrmSession();
    if (crm && needsAuthenticator(crm.email)) redirect("/login");
    redirect("/tasks/login");
  }
  return { session, today: dateKey(new Date()) };
}

export async function requireTasksApi(): Promise<{ session: CrmSession; today: string }> {
  const ops = await currentSession();
  if (ops && needsAuthenticator(ops.email)) {
    if (ops.stage !== "full") throw new UserFacingError("Sign in required.", 401);
    if (!grantAllows(ops.email, "tasks")) throw new UserFacingError("This account can't open tasks.", 403);
  }
  const session = await tasksSession();
  if (!session) {
    const crm = await readCrmSession();
    if (crm && needsAuthenticator(crm.email)) throw new UserFacingError("Sign in with the authenticator first.", 403);
    throw new UserFacingError("Sign in required.", 401);
  }
  return { session, today: dateKey(new Date()) };
}
