import { errorResponse, json } from "../../../../lib/guard";
import { parseFinanceSnapshot } from "../../../../lib/finance/parse";
import { saveFinanceSnapshot } from "../../../../lib/finance/snapshot";
import { FINANCE_REDIS_KEY } from "../../../../lib/finance/types";
import { bearerMatches } from "../../../../lib/crm/slack";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };
const MAX_BYTES = 500_000;

export async function POST(request: Request) {
  try {
    if (!bearerMatches(request.headers.get("authorization"), process.env.FINANCE_INGEST_TOKEN)) {
      return json({ error: "Unauthorized." }, 401, PRIVATE);
    }
    const text = await request.text();
    if (text.length > MAX_BYTES) return json({ error: "The snapshot is too large." }, 413, PRIVATE);
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      return json({ error: "The request was not valid JSON." }, 400, PRIVATE);
    }
    const snapshot = parseFinanceSnapshot(body);
    await saveFinanceSnapshot(snapshot);
    return json(
      { ok: true, key: FINANCE_REDIS_KEY, generatedAt: snapshot.generatedAt, months: snapshot.periods.length },
      200,
      PRIVATE,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
