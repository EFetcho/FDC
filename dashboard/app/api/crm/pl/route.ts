import { requireProjectPlApi } from "../../../../lib/crm/pl-guard";
import { loadProjectPlIndex } from "../../../../lib/crm/pl-store";
import { rollupTotals } from "../../../../lib/crm/pl";
import { errorResponse, json } from "../../../../lib/guard";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

/** Owner and Sales. Reads crm:pl:index. See CRM.md. */
export async function GET() {
  try {
    const gate = await requireProjectPlApi();
    if (gate instanceof Response) return gate;
    const loaded = await loadProjectPlIndex();
    if (loaded.status === "error") return json({ error: loaded.message }, 500, PRIVATE);
    if (loaded.status === "empty") {
      return json({ updatedAt: null, events: [], totals: rollupTotals([]) }, 200, PRIVATE);
    }
    return json({
      updatedAt: loaded.index.updatedAt,
      events: loaded.index.events,
      totals: rollupTotals(loaded.index.events),
    }, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}
