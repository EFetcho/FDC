import { readAnswers, readCustomLines, readOverrides } from "../../../../lib/cable-package/answers";
import { applyEdits, calculatePackage } from "../../../../lib/cable-package/calculate";
import { requireCablesApi } from "../../../../lib/cable-package/guard";
import { saveRoomPlan } from "../../../../lib/cable-package/plan-store";
import { loadShowDetail, roomById } from "../../../../lib/cable-package/shows";
import { errorResponse, json, readJson } from "../../../../lib/guard";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireCablesApi();
    const body = await readJson(request);
    const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
    const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
    if (!orderId || !roomId) return json({ error: "Show and room are required." }, 400);
    const detail = await loadShowDetail(orderId);
    const view = roomById(detail, roomId);
    if (!view) return json({ error: "That room is not on this show." }, 404);
    const answers = readAnswers(body.answers);
    const overrides = readOverrides(body.overrides);
    const customLines = readCustomLines(body.customLines);
    await saveRoomPlan(orderId, roomId, {
      answers,
      overrides,
      customLines,
      updatedAt: new Date().toISOString(),
    });
    const pkg = applyEdits(calculatePackage(view.room, answers), overrides, customLines);
    return json({ ok: true, pkg });
  } catch (error) {
    return errorResponse(error);
  }
}
