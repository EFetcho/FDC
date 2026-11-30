import { json } from "../../../../lib/guard";
import { dateKey } from "../../../../lib/time";
import { loadCrm } from "../../../../lib/crm/db";
import { bearerMatches, collectReminders, postSlack, reminderPayload } from "../../../../lib/crm/slack";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ error: "Unauthorized." }, 401);
  }
  const today = dateKey(new Date());
  const db = await loadCrm();
  const report = collectReminders(db, today);
  if (report.empty) return json({ ok: true, posted: false, reason: "Nothing due." });
  const result = await postSlack(reminderPayload(db, today, { now: new Date() }));
  if (!result.ok) return json({ ok: false, error: result.error }, 503);
  return json({
    ok: true,
    posted: true,
    via: result.via,
    overdue: report.overdue.length,
    dueToday: report.dueToday.length,
    stale: report.stale.length,
  });
}
