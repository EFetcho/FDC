import { cookies } from "next/headers";
import { accountGrant } from "../permissions";
import { resolveRole } from "./access";
import { ensureMember, loadCrm } from "./db";
import { CRM_COOKIE, readCrmToken } from "./token";
import type { Role } from "./types";

export type CrmSession = {
  email: string;
  name: string;
  role: Role;
  demo: boolean;
  exp: number;
};

export async function readCrmSession(): Promise<CrmSession | null> {
  const jar = await cookies();
  const token = await readCrmToken(jar.get(CRM_COOKIE)?.value);
  if (!token) return null;
  // Warehouse accounts are not added to the CRM team. CRM accounts keep their saved role.
  if (accountGrant(token.email) && !accountGrant(token.email)?.sections.includes("crm")) {
    return {
      email: token.email,
      name: token.name,
      role: "WAREHOUSE",
      demo: token.demo,
      exp: token.exp,
    };
  }
  const db = await ensureMember(await loadCrm(), { email: token.email, name: token.name });
  return {
    email: token.email,
    name: token.name,
    role: resolveRole(token.email, db.team),
    demo: token.demo,
    exp: token.exp,
  };
}

export { CRM_COOKIE, createCrmToken, crmCookieOptions, readCrmToken, rollCrmSession } from "./token";
