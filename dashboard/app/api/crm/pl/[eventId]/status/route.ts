import { requireProjectPlManageApi } from "../../../../../../lib/crm/pl-guard";
import { setProjectPlStatus } from "../../../../../../lib/crm/pl-store";
import { errorResponse, json, readJson } from "../../../../../../lib/guard";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

/** Owner only. Marks a project Final or reopens it to In progress. */
export async function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  try {
    const gate = await requireProjectPlManageApi();
    if (gate instanceof Response) return gate;
    const { eventId } = await context.params;
    const body = await readJson(request);
    const result = await setProjectPlStatus({
      lassoEventId: eventId,
      status: body.status,
      updatedBy: gate.email,
    });
    return json(result, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}
