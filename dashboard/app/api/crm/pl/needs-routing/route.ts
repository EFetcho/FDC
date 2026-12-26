import { requireProjectPlManageApi } from "../../../../../lib/crm/pl-guard";
import { loadProjectPlIndex, projectPlShowNames } from "../../../../../lib/crm/pl-store";
import { decideNeedsRoutingCharge, loadNeedsRouting } from "../../../../../lib/crm/needs-routing-store";
import { errorResponse, json, readJson } from "../../../../../lib/guard";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

async function showNames(): Promise<string[]> {
  const loaded = await loadProjectPlIndex();
  if (loaded.status !== "ready") return [];
  return projectPlShowNames(loaded.index);
}

/** Owner only. Unreviewed Needs Routing charges. Sales cannot open this. */
export async function GET() {
  try {
    const gate = await requireProjectPlManageApi();
    if (gate instanceof Response) return gate;
    const shows = await showNames();
    const loaded = await loadNeedsRouting(gate.email, shows);
    if (loaded.status === "error") return json({ error: loaded.message }, 500, PRIVATE);
    return json({ pending: loaded.pending, count: loaded.count, shows: loaded.shows }, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}

/** Owner only. Writes Eric's decision to column H after matching column I. */
export async function POST(request: Request) {
  try {
    const gate = await requireProjectPlManageApi();
    if (gate instanceof Response) return gate;
    const body = await readJson(request);
    const id = typeof body.id === "string" ? body.id : "";
    const decision = typeof body.decision === "string" ? body.decision : "";
    const shows = await showNames();
    const charge = await decideNeedsRoutingCharge(gate.email, { id, decision, shows });
    const loaded = await loadNeedsRouting(gate.email, shows);
    return json({
      charge,
      pending: loaded.status === "ready" ? loaded.pending : [],
      count: loaded.status === "ready" ? loaded.count : 0,
    }, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}
