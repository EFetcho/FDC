import { redirect } from "next/navigation";
import { currentSession } from "../cookies";
import { resolveRole } from "../crm/access";
import { loadCrm } from "../crm/db";
import { readCrmSession } from "../crm/session";
import type { Role } from "../crm/types";
import { UserFacingError } from "../errors";
import { canOpenWarehouse, isOwnerEmail, isWarehouseOnly } from "./access";

export type WarehouseViewer = {
  email: string;
  name: string;
  role: Role;
  demo: boolean;
  source: "crm" | "ops";
};

export async function readWarehouseViewer(): Promise<WarehouseViewer | null> {
  const crm = await readCrmSession();
  if (crm) {
    return { email: crm.email, name: crm.name, role: crm.role, demo: crm.demo, source: "crm" };
  }
  const ops = await currentSession();
  if (!ops || ops.stage !== "full") return null;
  let role: Role = isOwnerEmail(ops.email) ? "ADMIN" : "SALES";
  try {
    const db = await loadCrm();
    role = resolveRole(ops.email, db.team);
  } catch {
    // The operations sign-in still stands if the CRM record cannot be read.
  }
  return { email: ops.email, name: ops.name, role, demo: ops.demo, source: "ops" };
}

export async function requireWarehousePage(): Promise<WarehouseViewer> {
  const viewer = await readWarehouseViewer();
  if (!viewer) redirect("/warehouse/login");
  if (!canOpenWarehouse(viewer)) redirect(viewer.source === "crm" ? "/crm" : "/");
  return viewer;
}

export async function requireWarehouseApi(): Promise<WarehouseViewer> {
  const viewer = await readWarehouseViewer();
  if (!viewer) throw new UserFacingError("Sign in required.", 401);
  if (!canOpenWarehouse(viewer)) throw new UserFacingError("Warehouse access is required.", 403);
  return viewer;
}

/** Blocks the operations dashboard, which is where tasks live, for warehouse crew. */
export async function assertNotWarehouseCrew(email: string): Promise<void> {
  try {
    const db = await loadCrm();
    if (isWarehouseOnly({ email, role: resolveRole(email, db.team) })) {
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
