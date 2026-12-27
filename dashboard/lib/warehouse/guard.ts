import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import { resolveRole } from "../crm/access";
import { loadTeam } from "../crm/db";
import { readCrmSession } from "../crm/session";
import type { Role } from "../crm/types";
import { UserFacingError } from "../errors";
import { accountGrant, grantAllows, homePath } from "../permissions";
import { canOpenWarehouse, isOwnerEmail, isWarehouseOnly } from "./access";
import { inspectKioskAccess } from "./kiosk-server";
import { kioskViewer } from "./kiosk";

/** Listed warehouse accounts need the operations Google session. A CRM cookie alone is not enough. */
async function requireGrantSession(email: string, mode: "page" | "api"): Promise<void> {
  if (!accountGrant(email)) return;
  const ops = await currentSession();
  if (!ops || ops.email.toLowerCase() !== email.toLowerCase() || ops.stage !== "full") {
    if (mode === "api") throw new UserFacingError("Sign in required.", 401);
    redirect("/login");
  }
}

export type WarehouseViewer = {
  email: string;
  name: string;
  role: Role;
  demo: boolean;
  source: "crm" | "ops" | "kiosk";
};

export async function readWarehouseViewer(): Promise<WarehouseViewer | null> {
  const kiosk = await inspectKioskAccess();
  if (kiosk === "ok") return kioskViewer();
  if (kiosk === "ip-denied") return null;
  const ops = await currentSession();
  if (ops?.stage === "full" && accountGrant(ops.email)) {
    let role: Role = "WAREHOUSE";
    try {
      role = resolveRole(ops.email, await loadTeam());
    } catch {
      role = "WAREHOUSE";
    }
    return { email: ops.email, name: ops.name || accountGrant(ops.email)?.name || ops.email, role, demo: ops.demo, source: "ops" };
  }
  const crm = await readCrmSession();
  if (crm) {
    return { email: crm.email, name: crm.name, role: crm.role, demo: crm.demo, source: "crm" };
  }
  if (!ops || ops.stage !== "full") return null;
  let role: Role = isOwnerEmail(ops.email) ? "ADMIN" : "SALES";
  try {
    role = resolveRole(ops.email, await loadTeam());
  } catch {
    // The operations sign-in still stands if the CRM record cannot be read.
  }
  return { email: ops.email, name: ops.name, role, demo: ops.demo, source: "ops" };
}

export async function requireWarehousePage(): Promise<WarehouseViewer> {
  if ((await inspectKioskAccess()) === "ip-denied") redirect("/warehouse/login");
  const viewer = await readWarehouseViewer();
  if (!viewer) redirect("/warehouse/login");
  await requireGrantSession(viewer.email, "page");
  if (!canOpenWarehouse(viewer)) redirect(viewer.source === "crm" ? "/crm" : homePath(viewer.email));
  if (accountGrant(viewer.email) && !grantAllows(viewer.email, "warehouse")) redirect(homePath(viewer.email));
  return viewer;
}

export async function requireWarehouseApi(): Promise<WarehouseViewer> {
  if ((await inspectKioskAccess()) === "ip-denied") {
    throw new UserFacingError("Warehouse kiosk is locked to the shop network.", 403);
  }
  const viewer = await readWarehouseViewer();
  if (!viewer) throw new UserFacingError("Sign in required.", 401);
  await requireGrantSession(viewer.email, "api");
  if (!canOpenWarehouse(viewer)) throw new UserFacingError("Warehouse access is required.", 403);
  if (accountGrant(viewer.email) && !grantAllows(viewer.email, "warehouse")) {
    throw new UserFacingError("This account can't open the warehouse.", 403);
  }
  return viewer;
}

/** Blocks the operations dashboard for warehouse crew and for listed limited accounts. */
export async function assertNotWarehouseCrew(email: string): Promise<void> {
  if (accountGrant(email) && !grantAllows(email, "operations")) {
    throw new UserFacingError("This account can't open operations.", 403);
  }
  try {
    if (isWarehouseOnly({ email, role: resolveRole(email, await loadTeam()) })) {
      throw new UserFacingError("The warehouse role can't open operations.", 403);
    }
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
  }
}

export async function requireStencilEditor(): Promise<WarehouseViewer> {
  const viewer = await requireWarehouseApi();
  if (viewer.role !== "ADMIN" && !isOwnerEmail(viewer.email)) {
    throw new UserFacingError("An admin has to update the stencil list.", 403);
  }
  return viewer;
}
