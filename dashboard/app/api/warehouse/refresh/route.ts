import { assertSameOrigin, errorResponse, json } from "../../../../lib/guard";
import { clearOrderCache } from "../../../../lib/warehouse/jobs";
import { requireWarehouseApi } from "../../../../lib/warehouse/guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireWarehouseApi();
    await clearOrderCache();
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
