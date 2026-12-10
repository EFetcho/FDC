import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import type { Role } from "../crm/types";
import { readCrmSession } from "../crm/session";
import { UserFacingError } from "../errors";
import { accountGrant, grantAllows, hasPermission, homePath, isOwnerEmail, TASKS_NATIVE } from "../permissions";
import { dateKey } from "../time";

export type NativeViewer = {
  email: string;
  name: string;
  owner: boolean;
  role: Role;
  demo: boolean;
  today: string;
};

function viewerFrom(email: string, name: string, role: Role, demo: boolean): NativeViewer {
  const normalized = email.trim().toLowerCase();
  return {
    email: normalized,
    name: name.trim() || accountGrant(normalized)?.name || normalized,
    owner: isOwnerEmail(normalized),
    role,
    demo,
    today: dateKey(new Date()),
  };
}

export async function findNativeViewer(): Promise<NativeViewer | null> {
  const ops = await currentSession();
  if (ops?.stage === "full") {
    if (hasPermission({ email: ops.email, role: "owner" }, TASKS_NATIVE)) {
      return viewerFrom(ops.email, ops.name, "ADMIN", ops.demo);
    }
    if (accountGrant(ops.email)) return null;
  }
  const crm = await readCrmSession();
  if (crm && hasPermission({ email: crm.email, role: crm.role }, TASKS_NATIVE)) {
    return viewerFrom(crm.email, crm.name, crm.role, crm.demo);
  }
  return null;
}

export async function requireNativeTasksPage(): Promise<NativeViewer> {
  const viewer = await findNativeViewer();
  if (viewer) return viewer;
  const ops = await currentSession();
  if (ops?.stage === "full") {
    if (grantAllows(ops.email, "tasks")) redirect("/tasks");
    redirect(homePath(ops.email));
  }
  const crm = await readCrmSession();
  if (crm) redirect("/tasks");
  redirect("/tasks/login");
}

export async function requireNativeTasksApi(): Promise<NativeViewer> {
  const viewer = await findNativeViewer();
  if (viewer) return viewer;
  const ops = await currentSession();
  const crm = await readCrmSession();
  if ((ops && ops.stage === "full") || crm) {
    throw new UserFacingError("This account can't open the dashboard task list.", 403);
  }
  throw new UserFacingError("Sign in required.", 401);
}
