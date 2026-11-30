import { errorResponse, readJson } from "../../../../../lib/guard";
import { mutateCrm } from "../../../../../lib/crm/db";
import { requireCrmApi } from "../../../../../lib/crm/guard";
import { applyDealPatch, patchFromJson } from "../../../../../lib/crm/mutate";
import { publish } from "../../../../../lib/crm/publish";
import { notifyDeal } from "../../../../../lib/crm/slack";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { session, db: before, today } = await requireCrmApi();
    const patch = patchFromJson(await readJson(request));
    const previous = before.deals.find((deal) => deal.id === id);
    const { db, result } = await mutateCrm((db) => applyDealPatch(db, id, patch, session));
    if (previous && previous.stage !== "Won" && result.stage === "Won") await notifyDeal("won", db, result);
    return publish(db, today, result);
  } catch (error) {
    return errorResponse(error);
  }
}
