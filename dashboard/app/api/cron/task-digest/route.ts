import { bearerMatches } from "../../../../lib/crm/slack";
import { json } from "../../../../lib/guard";
import { runTaskDigest, tasksDigestEnabled } from "../../../../lib/tasks/digest";
import { dateKey } from "../../../../lib/time";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ error: "Unauthorized." }, 401);
  }
  if (!tasksDigestEnabled()) return json({ ok: true, enabled: false, sent: 0, failed: 0, skipped: 0 });
  const now = new Date();
  const result = await runTaskDigest({ now, today: dateKey(now) });
  if (result.failed > 0 && result.sent === 0) return json({ ok: false, ...result }, 503);
  return json({ ok: true, ...result });
}
