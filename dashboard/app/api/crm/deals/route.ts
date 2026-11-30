import { errorResponse, readJson } from "../../../../lib/guard";
import { mutateCrm } from "../../../../lib/crm/db";
import { requireCrmApi } from "../../../../lib/crm/guard";
import { createDeal, dealFromJson } from "../../../../lib/crm/mutate";
import { publish } from "../../../../lib/crm/publish";
import { notifyDeal } from "../../../../lib/crm/slack";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { session, today } = await requireCrmApi();
    const body = dealFromJson(await readJson(request));
    const { db, result } = await mutateCrm((db) => createDeal(db, body, session));
    await notifyDeal("new", db, result.deal);
    if (result.deal.stage === "Won") await notifyDeal("won", db, result.deal);
    return publish(db, today, result.deal);
  } catch (error) {
    return errorResponse(error);
  }
}
