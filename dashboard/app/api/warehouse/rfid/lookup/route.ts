import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { requireWarehouseApi } from "../../../../../lib/warehouse/guard";
import { lookupBarcode } from "../../../../../lib/warehouse/rfid-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireWarehouseApi();
    const body = await readJson(request);
    const code = typeof body.code === "string" ? body.code : "";
    const result = await lookupBarcode(code);
    if (!result.ok) return json({ ok: false, tone: result.tone, message: result.message });
    return json({
      ok: true,
      asset: result.asset,
      stencilSource: result.stencil.source,
      existingStencil: result.stencil.known ? result.stencil.value : null,
      proposedStencil: result.plan.stencil,
      adjusted: result.plan.adjusted,
      unchecked: result.unchecked,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
