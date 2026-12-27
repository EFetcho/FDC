import { bearerMatches } from "../../../../../lib/crm/slack";
import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { UserFacingError } from "../../../../../lib/errors";
import { canOpenWarehouse } from "../../../../../lib/warehouse/access";
import { readWarehouseViewer, requireStencilEditor } from "../../../../../lib/warehouse/guard";
import { inspectKioskAccess } from "../../../../../lib/warehouse/kiosk-server";
import { loadStencilSeed, saveStencilOverlay } from "../../../../../lib/warehouse/stencils";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

function lucy(request: Request): boolean {
  return bearerMatches(request.headers.get("authorization"), process.env.LASSO_LUCY_LOG_TOKEN);
}

export async function GET(request: Request) {
  try {
    if (!lucy(request)) {
      if ((await inspectKioskAccess()) === "ip-denied") {
        return json({ error: "Warehouse kiosk is locked to the shop network." }, 403, PRIVATE);
      }
      const viewer = await readWarehouseViewer();
      if (!viewer) return json({ error: "Sign in required." }, 401, PRIVATE);
      if (!canOpenWarehouse(viewer)) return json({ error: "Warehouse access is required." }, 403, PRIVATE);
    }
    const byAssetId = await loadStencilSeed();
    return json({
      byAssetId,
      note: "Nickname list keyed by serialized item id. RFID conversion does not use it. The old barcode is saved to Mfr Serial Number.",
    }, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const fromLucy = lucy(request);
    if (!fromLucy) {
      if ((await inspectKioskAccess()) === "ip-denied") {
        return json({ error: "Warehouse kiosk is locked to the shop network." }, 403, PRIVATE);
      }
      await requireStencilEditor();
    }
    const body = fromLucy ? await request.json() as Record<string, unknown> : await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserFacingError("Send byAssetId.");
    const replace = body.replace === true;
    const incoming = body.byAssetId;
    if (!incoming || typeof incoming !== "object") throw new UserFacingError("Send byAssetId.");
    const byAssetId = await saveStencilOverlay(incoming, replace);
    return json({ ok: true, byAssetId }, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}
