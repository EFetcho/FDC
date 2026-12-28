import { errorResponse, json } from "../../../../lib/guard";
import { UserFacingError } from "../../../../lib/errors";
import {
  parseWebsiteTrafficSnapshot,
  saveWebsiteTrafficSnapshot,
  WEBSITE_TRAFFIC_CACHE_HEADERS,
  websiteTrafficAuthStatus,
  websiteTrafficIngestToken,
} from "../../../../lib/website-traffic";

export const dynamic = "force-dynamic";

const MAX_BYTES = 100_000;

export async function POST(request: Request) {
  try {
    if (websiteTrafficAuthStatus(request.headers.get("authorization"), websiteTrafficIngestToken()) !== "ok") {
      return json({ error: "Unauthorized." }, 401, WEBSITE_TRAFFIC_CACHE_HEADERS);
    }
    const text = await request.text();
    if (text.length > MAX_BYTES) return json({ error: "The snapshot is too large." }, 413, WEBSITE_TRAFFIC_CACHE_HEADERS);
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      return json({ error: "The request was not valid JSON." }, 400, WEBSITE_TRAFFIC_CACHE_HEADERS);
    }
    let snapshot;
    try {
      snapshot = parseWebsiteTrafficSnapshot(body);
    } catch (error) {
      if (error instanceof UserFacingError) {
        return json({ error: error.message }, 400, WEBSITE_TRAFFIC_CACHE_HEADERS);
      }
      throw error;
    }
    await saveWebsiteTrafficSnapshot(snapshot);
    return json({ ok: true, updatedAt: snapshot.updatedAt }, 200, WEBSITE_TRAFFIC_CACHE_HEADERS);
  } catch (error) {
    return errorResponse(error);
  }
}
