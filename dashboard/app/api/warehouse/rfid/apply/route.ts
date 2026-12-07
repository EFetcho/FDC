import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { requireWarehouseApi } from "../../../../../lib/warehouse/guard";
import { applyConversion } from "../../../../../lib/warehouse/rfid-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const viewer = await requireWarehouseApi();
    const body = await readJson(request);
    const assetId = typeof body.assetId === "string" ? body.assetId : "";
    const barcode = typeof body.barcode === "string" ? body.barcode : "";
    const epc = typeof body.epc === "string" ? body.epc : "";
    const result = await applyConversion({ assetId, barcode, epc, actor: { email: viewer.email, name: viewer.name } });
    if (!result.ok) return json({ ok: false, tone: result.tone, message: result.message });
    return json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
