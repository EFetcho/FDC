import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { requireWarehouseApi } from "../../../../../lib/warehouse/guard";
import { undoChange } from "../../../../../lib/warehouse/rfid-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const viewer = await requireWarehouseApi();
    const body = await readJson(request);
    const id = typeof body.id === "string" ? body.id : "";
    const result = await undoChange(id, { email: viewer.email, name: viewer.name });
    if (!result.ok) return json(result);
    return json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
