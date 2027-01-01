import { requireCablesApi } from "../../../../lib/cable-package/guard";
import { buildDryRun, pushCablePackage } from "../../../../lib/cable-package/lasso-write";
import { rememberPushedLines } from "../../../../lib/cable-package/plan-store";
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
    const live = body.live === true;
    const roomName = view.room.copies > 1 ? `${view.room.name} x${view.room.copies}` : view.room.name;
    if (detail.sample) {
      if (live) return json({ error: "Sample shows cannot be pushed to Lasso." }, 409);
      const preview = buildDryRun({
        orderId,
        roomName,
        pkg: view.pkg,
        locked: detail.show.locked,
        orderTotal: detail.show.total,
      });
      return json({
        dryRun: true,
        sent: false,
        preview,
        message: "Dry run only. This sample show is not in Lasso, so nothing was written.",
        createdLineIds: [],
        added: [],
        alreadyThere: [],
        failed: [],
        rolledBack: false,
        leftoverLineIds: [],
        totalBefore: detail.show.total,
        totalAfter: detail.show.total,
      });
    }
    const result = await pushCablePackage({
      orderId,
      roomId,
      roomName,
      pkg: view.pkg,
      live,
    });
    if (result.createdLineIds.length > 0) await rememberPushedLines(orderId, roomId, result.createdLineIds);
    if (result.failed.length > 0) return json({ ...result, error: result.message }, 502);
    return json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
