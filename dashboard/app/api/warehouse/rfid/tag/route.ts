import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { requireWarehouseApi } from "../../../../../lib/warehouse/guard";
import { checkTag } from "../../../../../lib/warehouse/rfid-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireWarehouseApi();
    const body = await readJson(request);
    const epc = typeof body.epc === "string" ? body.epc : "";
    const assetId = typeof body.assetId === "string" ? body.assetId : "";
    const result = await checkTag(epc, assetId);
    if (!result.ok) return json({ ok: false, tone: result.tone, message: result.message });
    return json({ ok: true, epc: result.epc });
  } catch (error) {
    return errorResponse(error);
  }
}
