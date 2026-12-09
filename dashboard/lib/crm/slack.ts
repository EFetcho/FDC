import { timingSafeEqual } from "crypto";
import { appOrigin, demoMode } from "../config";
import { addDays, civilWeekday, diffDays, formatDayLabel, formatLongDate, isChicagoWeekend } from "../time";
import { formatBirthdayDate, upcomingBirthdays, type UpcomingBirthday } from "./birthday";
import { daysSince, formatMoney } from "./format";
import { followUpStatus, isStaleQuote } from "./status";
import { WON_VIA, type CrmDb, type Deal, type WonVia } from "./types";

export type SlackText = { type: "mrkdwn"; text: string } | { type: "plain_text"; text: string; emoji?: boolean };

export type SlackBlock =
  | { type: "header"; text: { type: "plain_text"; text: string; emoji?: boolean } }
  | { type: "context"; elements: { type: "mrkdwn"; text: string }[] }
  | { type: "section"; text: { type: "mrkdwn"; text: string } }
  | { type: "divider" };

export type SlackPayload = {
  text: string;
  blocks: SlackBlock[];
};

export type ReminderPayload = SlackPayload & {
  empty: boolean;
  overdue: number;
  dueThisWeekend: number;
  dueToday: number;
  stale: number;
  birthdaysToday: number;
  birthdaysThisWeekend: number;
  birthdaysThisWeek: number;
};

export type ReminderReport = {
  overdue: Deal[];
  dueToday: Deal[];
  stale: Deal[];
  empty: boolean;
};

const WEEKEND_SKIP_REASON = "Skipped. Slack reminders run Monday through Friday. Pass force=1 to post on a weekend.";

/** Saturday and Sunday in America/Chicago post nothing unless the URL has ?force=1. */
export function skipWeekendReminder(url: string, now: Date): { skip: true; reason: string } | { skip: false } {
  let force = false;
  try {
    force = new URL(url).searchParams.get("force") === "1";
  } catch {
    force = false;
  }
  if (force || !isChicagoWeekend(now)) return { skip: false };
  return { skip: true, reason: WEEKEND_SKIP_REASON };
}

export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  const expected = secret?.trim() ?? "";
  const token = header?.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const left = Buffer.from(token);
  const right = Buffer.from(expected);
  if (left.length === 0 || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function slackConfigured(): { bot: boolean; channel: boolean; webhook: boolean; ready: boolean } {
  const bot = Boolean(process.env.SLACK_BOT_TOKEN?.trim());
  const channel = Boolean(process.env.SLACK_CHANNEL_ID?.trim());
  const webhook = Boolean(process.env.SLACK_WEBHOOK_URL?.trim());
  return { bot, channel, webhook, ready: (bot && channel) || webhook };
}

function slackEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The deal field `wonVia` is the only value that tags a Won post. */
export function canonicalWonVia(value: unknown): WonVia | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return WON_VIA.find((item) => item === normalized);
}

/** Empty unless `wonVia` is lasso or email. The Won Slack post ends with this phrase. */
export function wonApprovalSuffix(wonVia: unknown): string {
  const via = canonicalWonVia(wonVia);
  if (via === "lasso") return "(via Lasso approval)";
  if (via === "email") return "(via email approval)";
  return "";
}

export function mentionFor(db: CrmDb, email: string | undefined): string {
  if (!email) return "Unassigned";
  const member = db.team.find((person) => person.email === email);
  if (member?.slackUserId) return `<@${member.slackUserId}>`;
  return slackEscape(member?.name || email);
}

export function assigneeEmail(deal: Deal): string {
  return deal.followUpAssigneeEmail || deal.ownerEmail;
}

export function collectReminders(db: CrmDb, today: string): ReminderReport {
  const overdue: Deal[] = [];
  const dueToday: Deal[] = [];
  const stale: Deal[] = [];
  for (const deal of db.deals) {
    const status = followUpStatus(deal, today);
    if (status === "Overdue") overdue.push(deal);
    else if (status === "Due Today") dueToday.push(deal);
    if (isStaleQuote(deal, today)) stale.push(deal);
  }
  const byValue = (a: Deal, b: Deal) => b.value - a.value;
  overdue.sort(byValue);
  dueToday.sort(byValue);
  stale.sort(byValue);
  return { overdue, dueToday, stale, empty: overdue.length + dueToday.length + stale.length === 0 };
}

function isMonday(today: string): boolean {
  return civilWeekday(today) === 1;
}

/** Saturday or Sunday immediately before this Monday. */
function isThisWeekendDate(key: string, today: string): boolean {
  if (!isMonday(today)) return false;
  const delta = diffDays(key, today);
  return delta === -1 || delta === -2;
}

function weekendDayLabel(key: string, today: string): string {
  return formatDayLabel(key, today).replace(/^Yesterday · /, "");
}

function dealLine(db: CrmDb, deal: Deal, today: string, origin: string, kind: "overdue" | "weekend" | "today" | "stale"): string {
  const company = db.companies.find((item) => item.id === deal.companyId);
  const who = mentionFor(db, assigneeEmail(deal));
  const url = `${origin}/crm/deals/${deal.id}`;
  const name = slackEscape(deal.eventName);
  const place = slackEscape(deal.venue || company?.name || "Venue TBD");
  const money = formatMoney(deal.value);
  let detail = `${who} · ${money} · ${slackEscape(deal.stage)} · ${place}`;
  if (kind === "stale") {
    detail += ` · no activity for ${daysSince(deal.lastActivityAt, today)} days`;
  } else if (deal.followUpDate) {
    const when = kind === "weekend"
      ? `this weekend · ${weekendDayLabel(deal.followUpDate, today)}`
      : formatDayLabel(deal.followUpDate, today);
    detail += kind === "today" ? ` · follow-up ${when}` : ` · follow-up was ${when}`;
  }
  if (deal.followUpNote) detail += ` · ${slackEscape(deal.followUpNote)}`;
  return `*${name}*\n${detail}\n<${url}|Open deal>`;
}

function section(title: string, deals: Deal[], db: CrmDb, today: string, origin: string, kind: "overdue" | "weekend" | "today" | "stale"): SlackBlock[] {
  if (deals.length === 0) return [];
  const shown = deals.slice(0, 15);
  const blocks: SlackBlock[] = [
    { type: "section", text: { type: "mrkdwn", text: `*${title}* · ${deals.length}` } },
  ];
  for (const deal of shown) {
    blocks.push({ type: "section", text: { type: "mrkdwn", text: dealLine(db, deal, today, origin, kind) } });
  }
  if (deals.length > shown.length) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `+${deals.length - shown.length} more in the CRM` }],
    });
  }
  return blocks;
}

function birthdayBlocks(rows: UpcomingBirthday[], title: string, withDate: boolean): SlackBlock[] {
  if (rows.length === 0) return [];
  const shown = rows.slice(0, 15);
  const lines = shown.map((row) => {
    const name = slackEscape(row.name);
    const company = slackEscape(row.companyName);
    if (!withDate) return `${name} · ${company}`;
    return `${name} · ${company} · ${slackEscape(formatBirthdayDate(row.date))}`;
  });
  const blocks: SlackBlock[] = [
    { type: "section", text: { type: "mrkdwn", text: `*${title}*\n${lines.join("\n")}` } },
  ];
  if (rows.length > shown.length) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `+${rows.length - shown.length} more in the CRM` }],
    });
  }
  return blocks;
}

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function reminderPayload(
  db: CrmDb,
  today: string,
  options?: { test?: boolean; origin?: string; now?: Date },
): ReminderPayload {
  const origin = (options?.origin ?? appOrigin()).replace(/\/$/, "");
  const report = collectReminders(db, today);
  const weekendDue = report.overdue.filter((deal) => deal.followUpDate != null && isThisWeekendDate(deal.followUpDate, today));
  const overdue = report.overdue.filter((deal) => !weekendDue.includes(deal));
  const upcoming = upcomingBirthdays(db.contacts, db.companies, today);
  const todayBirthdays = upcoming.filter((row) => row.daysAway === 0);
  const weekBirthdays = upcoming.filter((row) => row.daysAway > 0);
  const weekendBirthdays = isMonday(today)
    ? upcomingBirthdays(db.contacts, db.companies, addDays(today, -2), 2)
    : [];
  const dateLabel = formatLongDate(options?.now ?? new Date(`${today}T16:00:00Z`));
  const blocks: SlackBlock[] = [
    { type: "header", text: { type: "plain_text", text: options?.test ? "FDC sales follow-ups (test)" : "FDC sales follow-ups", emoji: true } },
    { type: "context", elements: [{ type: "mrkdwn", text: `${dateLabel} · Eastern Time · <${origin}/crm|Open the pipeline>` }] },
  ];
  if (options?.test) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: "Sent from CRM settings to confirm the Slack connection." }],
    });
  }
  blocks.push(...section("Due this weekend", weekendDue, db, today, origin, "weekend"));
  blocks.push(...section("Overdue", overdue, db, today, origin, "overdue"));
  blocks.push(...section("Due today", report.dueToday, db, today, origin, "today"));
  blocks.push(...section("Stale quotes", report.stale, db, today, origin, "stale"));
  if (report.empty) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: "Nothing is overdue, due today, or sitting stale on a quote." },
    });
  }
  blocks.push(...birthdayBlocks(weekendBirthdays, "Birthdays this weekend", true));
  blocks.push(...birthdayBlocks(todayBirthdays, "Birthdays today", false));
  blocks.push(...birthdayBlocks(weekBirthdays, "Birthdays this week", true));
  const counts = [
    weekendDue.length ? `${countLabel(weekendDue.length, "follow-up")} due this weekend` : "",
    `${overdue.length} overdue`,
    `${report.dueToday.length} due today`,
    `${report.stale.length} stale quotes`,
  ].filter(Boolean).join(", ");
  const birthdayNote = [
    weekendBirthdays.length ? countLabel(weekendBirthdays.length, "birthday") + " this weekend" : "",
    todayBirthdays.length ? countLabel(todayBirthdays.length, "birthday") + " today" : "",
    weekBirthdays.length ? countLabel(weekBirthdays.length, "birthday") + " this week" : "",
  ].filter(Boolean);
  return {
    text: `FDC sales follow-ups: ${counts}${birthdayNote.length ? `, ${birthdayNote.join(", ")}` : ""}`,
    blocks,
    empty: report.empty && todayBirthdays.length === 0 && weekBirthdays.length === 0 && weekendBirthdays.length === 0,
    overdue: overdue.length,
    dueThisWeekend: weekendDue.length,
    dueToday: report.dueToday.length,
    stale: report.stale.length,
    birthdaysToday: todayBirthdays.length,
    birthdaysThisWeekend: weekendBirthdays.length,
    birthdaysThisWeek: weekBirthdays.length,
  };
}

export function instantPayload(kind: "new" | "won", db: CrmDb, deal: Deal, origin: string): SlackPayload {
  const who = mentionFor(db, deal.ownerEmail);
  const url = `${origin.replace(/\/$/, "")}/crm/deals/${deal.id}`;
  const name = slackEscape(deal.eventName);
  const money = formatMoney(deal.value);
  const suffix = kind === "won" ? wonApprovalSuffix(deal.wonVia) : "";
  const headline = kind === "won" ? `Won · *${name}*` : `New lead · *${name}*`;
  const text = kind === "won" ? `Won: ${deal.eventName} (${money})` : `New lead: ${deal.eventName} (${money})`;
  const body = `${headline}\n${who} · ${money} · ${slackEscape(deal.venue || "Venue TBD")}\n<${url}|Open deal>`;
  return {
    text: suffix ? `${text} ${suffix}` : text,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: suffix ? `${body}\n${suffix}` : body } },
    ],
  };
}

export async function postSlack(payload: SlackPayload): Promise<{ ok: true; via: "bot" | "webhook" } | { ok: false; error: string }> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  const channel = process.env.SLACK_CHANNEL_ID?.trim();
  if (token && channel) {
    try {
      const response = await fetch("https://slack.com/api/chat.postMessage", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ channel, text: payload.text, blocks: payload.blocks, unfurl_links: false }),
        signal: AbortSignal.timeout(20_000),
      });
      const json = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || json.ok === false) {
        return { ok: false, error: json.error || "Slack did not accept the reminder." };
      }
      return { ok: true, via: "bot" };
    } catch {
      return { ok: false, error: "Could not reach Slack." };
    }
  }
  const webhook = process.env.SLACK_WEBHOOK_URL?.trim();
  if (webhook) {
    try {
      const response = await fetch(webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: payload.text, blocks: payload.blocks }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) return { ok: false, error: "The Slack webhook did not accept the reminder." };
      return { ok: true, via: "webhook" };
    } catch {
      return { ok: false, error: "Could not reach the Slack webhook." };
    }
  }
  return { ok: false, error: "Slack is not configured. Add a bot token and channel, or a webhook URL." };
}

export async function notifyDeal(
  kind: "new" | "won",
  db: CrmDb,
  deal: Deal,
): Promise<{ posted: boolean; reason?: string; error?: string }> {
  if (demoMode()) return { posted: false, reason: "Demo mode is on." };
  if (!slackConfigured().ready) return { posted: false, reason: "Slack is not configured." };
  try {
    const result = await postSlack(instantPayload(kind, db, deal, appOrigin()));
    if (!result.ok) {
      console.error("Slack alert skipped", result.error);
      return { posted: false, error: result.error };
    }
    return { posted: true };
  } catch (error) {
    console.error("Slack alert failed", error instanceof Error ? error.message : error);
    return { posted: false, error: "Could not reach Slack." };
  }
}
