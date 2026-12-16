import { errorResponse, json } from "../../../../../lib/guard";
import { requireWarehouseApi } from "../../../../../lib/warehouse/guard";
import { lookupSerializedItems } from "../../../../../lib/warehouse/rfid-service";

export const dynamic = "force-dynamic";

/** Read-only item lookup. Lasso is only queried with GET. */
export async function GET(request: Request) {
  try {
    await requireWarehouseApi();
    const url = new URL(request.url);
    const code = url.searchParams.get("code") ?? "";
    const result = await lookupSerializedItems(code);
    if (!result.ok) {
      if (result.unknown) return json({ ok: true, unknown: true, message: result.message });
      return json({ ok: false, unknown: false, message: result.message });
    }
    return json({
      ok: true,
      unknown: false,
      matches: result.matches,
      total: result.total,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
