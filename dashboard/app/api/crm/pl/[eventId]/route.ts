import { requireProjectPlApi } from "../../../../../lib/crm/pl-guard";
import { readProjectPlEvent } from "../../../../../lib/crm/pl-store";
import { errorResponse, json } from "../../../../../lib/guard";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

/** Owner and Sales. Reads crm:pl:event:<id>. See CRM.md. */
export async function GET(_request: Request, context: { params: Promise<{ eventId: string }> }) {
  try {
    const gate = await requireProjectPlApi();
    if (gate instanceof Response) return gate;
    const { eventId } = await context.params;
    const record = await readProjectPlEvent(eventId);
    return json({ record }, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}
