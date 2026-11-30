import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { requireCrmApi } from "../../../../../lib/crm/guard";
import { postSlack, reminderPayload } from "../../../../../lib/crm/slack";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await readJson(request);
    const { db, today } = await requireCrmApi(true);
    const preview = reminderPayload(db, today, { test: true, now: new Date() });
    const result = await postSlack(preview);
    if (!result.ok) return json({ ok: false, error: result.error, preview });
    return json({ ok: true, via: result.via, preview });
  } catch (error) {
    return errorResponse(error);
  }
}
