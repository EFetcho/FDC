import { errorResponse, json } from "../../../../../lib/guard";
import { requireWarehouseApi } from "../../../../../lib/warehouse/guard";
import { readSerializedItem } from "../../../../../lib/warehouse/rfid-service";

export const dynamic = "force-dynamic";

/** Read-only. Lasso is only queried with GET. */
export async function GET(request: Request) {
  try {
    await requireWarehouseApi();
    const url = new URL(request.url);
    const code = url.searchParams.get("code") ?? "";
    const matchTag = url.searchParams.get("matchTag") === "1";
    const result = await readSerializedItem(code, { matchTag });
    if (!result.ok) {
      if (result.unknown) return json({ ok: true, unknown: true, message: result.message });
      return json({ ok: false, unknown: false, message: result.message });
    }
    return json({
      ok: true,
      unknown: false,
      item: result.item,
      asset: { productName: result.item.productName },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
