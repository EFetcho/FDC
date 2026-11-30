import { errorResponse, readJson } from "../../../../../../lib/guard";
import { mutateCrm } from "../../../../../../lib/crm/db";
import { requireCrmApi } from "../../../../../../lib/crm/guard";
import { addTouch } from "../../../../../../lib/crm/mutate";
import { publish } from "../../../../../../lib/crm/publish";
import type { TouchInput } from "../../../../../../lib/crm/mutate";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { session, today } = await requireCrmApi();
    const body = await readJson(request);
    const input: TouchInput = {
      kind: body.kind === "email" || body.kind === "call" || body.kind === "note" ? body.kind : "note",
      text: typeof body.text === "string" ? body.text : "",
    };
    const { db, result } = await mutateCrm((db) => addTouch(db, id, input, session));
    return publish(db, today, result);
  } catch (error) {
    return errorResponse(error);
  }
}
