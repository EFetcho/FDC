import { json } from "../../../../lib/guard";
import { dateKey } from "../../../../lib/time";
import { loadCrm } from "../../../../lib/crm/db";
import { bearerMatches, postSlack, reminderPayload } from "../../../../lib/crm/slack";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ error: "Unauthorized." }, 401);
  }
  const today = dateKey(new Date());
  const db = await loadCrm();
  const payload = reminderPayload(db, today, { now: new Date() });
  if (payload.empty) return json({ ok: true, posted: false, reason: "Nothing due." });
  const result = await postSlack(payload);
  if (!result.ok) return json({ ok: false, error: result.error }, 503);
  return json({
    ok: true,
    posted: true,
    via: result.via,
    overdue: payload.overdue,
    dueToday: payload.dueToday,
    stale: payload.stale,
    birthdaysToday: payload.birthdaysToday,
    birthdaysThisWeek: payload.birthdaysThisWeek,
  });
}
