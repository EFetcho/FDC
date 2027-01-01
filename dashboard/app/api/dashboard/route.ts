import { loadCachedDashboard } from "../../../lib/dashboard";
import { errorResponse, json, requireFullSession } from "../../../lib/guard";
import { assertNotWarehouseCrew } from "../../../lib/warehouse/guard";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireFullSession();
    await assertNotWarehouseCrew(session.email);
    return json(await loadCachedDashboard(session, { refresh: true }));
  } catch (error) {
    return errorResponse(error);
  }
}
