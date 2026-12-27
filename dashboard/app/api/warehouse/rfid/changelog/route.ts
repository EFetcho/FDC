import { bearerMatches } from "../../../../../lib/crm/slack";
import { errorResponse, json } from "../../../../../lib/guard";
import { changelogDocument, loadChanges } from "../../../../../lib/warehouse/changelog";
import { readWarehouseViewer } from "../../../../../lib/warehouse/guard";
import { canOpenWarehouse } from "../../../../../lib/warehouse/access";
import { inspectKioskAccess } from "../../../../../lib/warehouse/kiosk-server";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    const lucy = bearerMatches(request.headers.get("authorization"), process.env.LASSO_LUCY_LOG_TOKEN);
    if (!lucy) {
      if ((await inspectKioskAccess()) === "ip-denied") {
        return json({ error: "Warehouse kiosk is locked to the shop network." }, 403, PRIVATE);
      }
      const viewer = await readWarehouseViewer();
      if (!viewer) return json({ error: "Sign in required." }, 401, PRIVATE);
      if (!canOpenWarehouse(viewer)) return json({ error: "Warehouse access is required." }, 403, PRIVATE);
    }
    const changes = await loadChanges();
    return json(changelogDocument(changes), 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}
