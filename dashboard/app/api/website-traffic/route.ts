import { errorResponse, json, requireFullSession } from "../../../lib/guard";
import { assertNotWarehouseCrew } from "../../../lib/warehouse/guard";
import { loadWebsiteTrafficSnapshot, WEBSITE_TRAFFIC_CACHE_HEADERS } from "../../../lib/website-traffic";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireFullSession();
    await assertNotWarehouseCrew(session.email);
    const snapshot = await loadWebsiteTrafficSnapshot();
    return json({ snapshot }, 200, WEBSITE_TRAFFIC_CACHE_HEADERS);
  } catch (error) {
    return errorResponse(error);
  }
}
