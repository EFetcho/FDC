import { errorResponse, readJson } from "../../../../lib/guard";
import { resetDemoData } from "../../../../lib/crm/db";
import { requireCrmApi } from "../../../../lib/crm/guard";
import { json } from "../../../../lib/guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await readJson(request);
    await requireCrmApi(true);
    await resetDemoData();
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
