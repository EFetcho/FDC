import { googleFetch } from "../google";
import { addDays, dateKey } from "../time";
import type { NativeTask } from "./model";
import { readAllTasks } from "./native";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UPCOMING_DAYS = 14;

export function tasksDigestEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.TASKS_DIGEST_ENABLED?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

export function digestFrom(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.TASKS_DIGEST_FROM?.trim().toLowerCase();
  if (configured && EMAIL.test(configured)) return configured;
  return "fetcho@fdcav.com";
}

export type DigestMessage = {
  to: string;
  subject: string;
  text: string;
  overdue: number;
  today: number;
  upcoming: number;
};

function prettyDate(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function linesFor(tasks: NativeTask[], today: string): string[] {
  return [...tasks]
    .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || a.title.localeCompare(b.title, "en"))
    .map((task) => {
      const due = task.dueDate && task.dueDate !== today ? ` (due ${prettyDate(task.dueDate)})` : "";
      const list = task.list && task.list !== "Inbox" ? ` — ${task.list}` : "";
      return `- ${oneLine(task.title)}${due}${list}`;
    });
}

export function buildDigests(tasks: readonly NativeTask[], today: string): DigestMessage[] {
  const horizon = addDays(today, UPCOMING_DAYS);
  const byPerson = new Map<string, NativeTask[]>();
  for (const task of tasks) {
    if (!task.assignee || task.status === "done") continue;
    const list = byPerson.get(task.assignee) ?? [];
    list.push(task);
    byPerson.set(task.assignee, list);
  }
  const subject = `Tasks for ${prettyDate(today)}`;
  const messages: DigestMessage[] = [];
  for (const [email, mine] of [...byPerson.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const overdue = mine.filter((task) => task.dueDate != null && task.dueDate < today);
    const dueToday = mine.filter((task) => task.dueDate === today);
    const upcoming = mine.filter((task) => task.dueDate != null && task.dueDate > today && task.dueDate <= horizon);
    const undated = mine.filter((task) => !task.dueDate).length;
    if (overdue.length + dueToday.length + upcoming.length === 0) continue;
    const parts = [`Your open tasks for ${prettyDate(today)}.`, ""];
    if (overdue.length) {
      parts.push("Overdue", ...linesFor(overdue, today), "");
    }
    if (dueToday.length) {
      parts.push("Today", ...linesFor(dueToday, today), "");
    }
    if (upcoming.length) {
      parts.push(`Upcoming (next ${UPCOMING_DAYS} days)`, ...linesFor(upcoming, today), "");
    }
    if (undated) parts.push(`You also have ${undated} open ${undated === 1 ? "task" : "tasks"} with no due date.`, "");
    parts.push("Open them at https://dash.firstduecom.com/tasks/mine");
    messages.push({
      to: email,
      subject,
      text: parts.join("\n").trim(),
      overdue: overdue.length,
      today: dueToday.length,
      upcoming: upcoming.length,
    });
  }
  return messages;
}

function rawMessage(from: string, message: DigestMessage): string {
  const headers = [
    `From: FDC Tasks <${from}>`,
    `To: ${message.to}`,
    `Subject: ${message.subject.replace(/[\r\n]/g, " ")}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    message.text,
  ];
  return Buffer.from(headers.join("\r\n"), "utf8").toString("base64url");
}

export async function sendDigestMessage(from: string, message: DigestMessage): Promise<void> {
  await googleFetch(from, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    body: JSON.stringify({ raw: rawMessage(from, message) }),
  });
}

export type DigestRun = {
  enabled: boolean;
  sent: number;
  failed: number;
  skipped: number;
};

export async function runTaskDigest(options?: {
  now?: Date;
  today?: string;
  env?: NodeJS.ProcessEnv;
  loadTasks?: () => Promise<NativeTask[]>;
  send?: (from: string, message: DigestMessage) => Promise<void>;
}): Promise<DigestRun> {
  const env = options?.env ?? process.env;
  if (!tasksDigestEnabled(env)) return { enabled: false, sent: 0, failed: 0, skipped: 0 };
  const now = options?.now ?? new Date();
  const today = options?.today ?? dateKey(now);
  const tasks = await (options?.loadTasks ?? readAllTasks)();
  const openAssignees = new Set(tasks.flatMap((task) => (task.assignee && task.status !== "done" ? [task.assignee] : [])));
  const messages = buildDigests(tasks, today);
  const from = digestFrom(env);
  const send = options?.send ?? sendDigestMessage;
  let sent = 0;
  let failed = 0;
  for (const message of messages) {
    try {
      await send(from, message);
      sent += 1;
    } catch (error) {
      failed += 1;
      console.error("Task digest failed", message.to, error instanceof Error ? error.message : error);
    }
  }
  return { enabled: true, sent, failed, skipped: Math.max(0, openAssignees.size - messages.length) };
}
