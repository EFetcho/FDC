import { json } from "../../../../lib/guard";
import { dateKey } from "../../../../lib/time";
import { loadCrm } from "../../../../lib/crm/db";
import { bearerMatches, postSlack, reminderPayload, skipWeekendReminder } from "../../../../lib/crm/slack";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ error: "Unauthorized." }, 401);
  }
  const now = new Date();
  const skip = skipWeekendReminder(request.url, now);
  if (skip.skip) return json({ ok: true, posted: false, skipped: true, reason: skip.reason });
  const today = dateKey(now);
  const db = await loadCrm();
  const payload = reminderPayload(db, today, { now });
  if (payload.empty) return json({ ok: true, posted: false, reason: "Nothing due." });
  const result = await postSlack(payload);
  if (!result.ok) return json({ ok: false, error: result.error }, 503);
  return json({
    ok: true,
    posted: true,
    via: result.via,
    overdue: payload.overdue,
    dueThisWeekend: payload.dueThisWeekend,
    dueToday: payload.dueToday,
    stale: payload.stale,
    birthdaysToday: payload.birthdaysToday,
    birthdaysThisWeekend: payload.birthdaysThisWeekend,
    birthdaysThisWeek: payload.birthdaysThisWeek,
  });
}
