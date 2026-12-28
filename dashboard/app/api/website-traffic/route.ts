import { UserFacingError } from "../../../lib/errors";
import { errorResponse, json, requireFullSession } from "../../../lib/guard";
import { canViewWebsiteStats } from "../../../lib/permissions";
import { assertNotWarehouseCrew } from "../../../lib/warehouse/guard";
import { loadWebsiteTrafficBundle, WEBSITE_TRAFFIC_CACHE_HEADERS } from "../../../lib/website-traffic";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireFullSession();
    await assertNotWarehouseCrew(session.email);
    if (!canViewWebsiteStats(session.email)) {
      throw new UserFacingError("This account can't open website stats.", 403);
    }
    const bundle = await loadWebsiteTrafficBundle();
    return json(
      { snapshot: bundle.snapshot, fdcemergency: bundle.fdcemergency },
      200,
      WEBSITE_TRAFFIC_CACHE_HEADERS,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
