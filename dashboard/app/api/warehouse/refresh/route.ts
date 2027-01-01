import { assertSameOrigin, errorResponse, json } from "../../../../lib/guard";
import { refreshWarehouseLists } from "../../../../lib/warehouse/jobs";
import { requireWarehouseApi } from "../../../../lib/warehouse/guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireWarehouseApi();
    const result = await refreshWarehouseLists();
    return json({ ok: true, warning: result.warning ?? null });
  } catch (error) {
    return errorResponse(error);
  }
}
