import { errorResponse, json } from "../../../../lib/guard";
import { mutateCrm } from "../../../../lib/crm/db";
import { markDealWon, wonMarkFromJson } from "../../../../lib/crm/mutate";
import { bearerMatches, canonicalWonVia, notifyDeal, wonApprovalSuffix } from "../../../../lib/crm/slack";
import type { Actor } from "../../../../lib/crm/types";

export const dynamic = "force-dynamic";

const ACTOR: Actor = { email: "approvals@fdcav.com", name: "Won approval" };

export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ error: "Unauthorized." }, 401);
  }
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "The request was empty." }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "The request was not valid." }, 400);
    }
    const input = wonMarkFromJson(body as Record<string, unknown>);
    const { db, result } = await mutateCrm((db) => markDealWon(db, input.dealId, input.wonVia, ACTOR));
    const slack = await notifyDeal("won", db, result);
    return json(
      {
        ok: !slack.error,
        dealId: result.id,
        stage: result.stage,
        wonVia: canonicalWonVia(result.wonVia) ?? null,
        posted: slack.posted,
        tag: wonApprovalSuffix(result.wonVia) || null,
        ...(slack.reason ? { reason: slack.reason } : {}),
        ...(slack.error ? { error: slack.error } : {}),
      },
      slack.error ? 503 : 200,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
