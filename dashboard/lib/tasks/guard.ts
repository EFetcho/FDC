import { redirect } from "next/navigation";
import { UserFacingError } from "../errors";
import { dateKey } from "../time";
import { readCrmSession, type CrmSession } from "../crm/session";

export async function requireTasksPage(): Promise<{ session: CrmSession; today: string }> {
  const session = await readCrmSession();
  if (!session) redirect("/tasks/login");
  return { session, today: dateKey(new Date()) };
}

export async function requireTasksApi(): Promise<{ session: CrmSession; today: string }> {
  const session = await readCrmSession();
  if (!session) throw new UserFacingError("Sign in required.", 401);
  return { session, today: dateKey(new Date()) };
}
