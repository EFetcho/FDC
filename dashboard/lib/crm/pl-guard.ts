import type { FinanceRole } from "../finance/access";
import { financePrincipal, type FinancePrincipal } from "../finance/guard";
import { json } from "../guard";
import { projectPlHttpStatus, projectPlManageHttpStatus } from "../permissions";

const PRIVATE = { "Cache-Control": "no-store" };

export function projectPlSubject(viewer: { email: string; role: FinanceRole } | null) {
  if (!viewer) return null;
  return { email: viewer.email, role: viewer.role };
}

export async function requireProjectPlApi(): Promise<FinancePrincipal | Response> {
  const principal = await financePrincipal();
  const status = projectPlHttpStatus(projectPlSubject(principal));
  if (!principal || status === 401) return json({ error: "Sign in required." }, 401, PRIVATE);
  if (status === 403) return json({ error: "You can't view project P&L." }, 403, PRIVATE);
  return principal;
}

/** Needs Routing and Mark Final. Sales receives 403. */
export async function requireProjectPlManageApi(): Promise<FinancePrincipal | Response> {
  const principal = await financePrincipal();
  const status = projectPlManageHttpStatus(projectPlSubject(principal));
  if (!principal || status === 401) return json({ error: "Sign in required." }, 401, PRIVATE);
  if (status === 403) return json({ error: "You can't review project charges or close a project." }, 403, PRIVATE);
  return principal;
}
