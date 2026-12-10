import { randomBytes } from "crypto";
import { UserFacingError } from "../errors";
import { ACCOUNT_GRANTS, PERMISSION_GRANTS, TASKS_NATIVE, ownerEmails } from "../permissions";
import { store } from "../store";
import { isDateKey } from "./schema";
import {
  PRIORITIES,
  STATUSES,
  assignedTo,
  canSeeTask,
  compareByDue,
  normalizeListName,
  type NativeTask,
  type Priority,
  type Status,
  type TaskAuditAction,
  type TaskAuditEntry,
  type TaskChange,
  type TaskListRecord,
  type TaskViewer,
} from "./model";

const PREFIX = "tasks:v2:";
const ATTEMPTS = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TASK_ID = /^nt_[A-Za-z0-9_]{8,120}$/;
const SLACK_RECORD = /^[A-Za-z0-9_-]{4,80}$/;
const DEAL_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;

export function taskRecordKey(id: string): string {
  return `${PREFIX}item:${id}`;
}

export function taskIndexKey(): string {
  return `${PREFIX}ids`;
}

export function taskAuditKey(id: string): string {
  return `${PREFIX}audit:${id}`;
}

export function taskSlackKey(recordId: string): string {
  return `${PREFIX}slack:${recordId}`;
}

export function taskListKey(name: string): string {
  return `${PREFIX}list:${encodeURIComponent(normalizeListName(name) || "inbox")}`;
}

export function taskListIndexKey(): string {
  return `${PREFIX}list-ids`;
}

export function importedTaskId(slackRecordId: string): string {
  return `nt_slack_${slackRecordId}`;
}

export type NativeTaskPatch = {
  title?: string;
  notes?: string;
  assignee?: string | null;
  dueDate?: string | null;
  priority?: Priority;
  status?: Status;
  list?: string;
  lassoEventId?: string | null;
  crmDealId?: string | null;
};

export type NewTaskInput = {
  actor: string;
  title: string;
  notes?: string;
  assignee?: string | null;
  dueDate?: string | null;
  priority?: Priority;
  status?: Status;
  list?: string;
  lassoEventId?: string | null;
  crmDealId?: string | null;
  slackRecordId?: string | null;
  id?: string;
  now?: Date;
  source?: "create" | "import";
};

export type NativeBoard = {
  today: string;
  viewer: { email: string; name: string; owner: boolean };
  mine: string[];
  tasks: NativeTask[];
  lists: { name: string; members: string[] }[];
  people: { email: string; name: string }[];
};

function stamp(now?: Date): string {
  return (now ?? new Date()).toISOString();
}

function cleanEmail(value: unknown, label: string): string {
  if (typeof value !== "string") throw new UserFacingError(`${label} has to be an email.`);
  const email = value.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 120) throw new UserFacingError(`${label} is not a valid email.`);
  return email;
}

function cleanOptionalEmail(value: unknown): string | null {
  if (value == null || value === "") return null;
  return cleanEmail(value, "Assignee");
}

function cleanTitle(value: unknown): string {
  if (typeof value !== "string") throw new UserFacingError("Enter a title.");
  const title = value.trim().replace(/\s+/g, " ");
  if (!title) throw new UserFacingError("Enter a title.");
  if (title.length > 300) throw new UserFacingError("That title is too long.");
  return title;
}

function cleanNotes(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value !== "string") throw new UserFacingError("Notes have to be text.");
  const notes = value.replace(/\r\n/g, "\n").trim();
  if (notes.length > 8000) throw new UserFacingError("Those notes are too long.");
  return notes;
}

function cleanDue(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && isDateKey(value)) return value;
  throw new UserFacingError("That due date is not a real date.");
}

function cleanList(value: unknown): string {
  if (value == null || value === "") return "Inbox";
  if (typeof value !== "string") throw new UserFacingError("The list name has to be text.");
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) return "Inbox";
  if (name.length > 80) throw new UserFacingError("That list name is too long.");
  return name;
}

function cleanPriority(value: unknown): Priority {
  if (typeof value !== "string" || !PRIORITIES.includes(value as Priority)) {
    throw new UserFacingError("Priority has to be low, normal, high, or urgent.");
  }
  return value as Priority;
}

function cleanStatus(value: unknown): Status {
  if (typeof value !== "string" || !STATUSES.includes(value as Status)) {
    throw new UserFacingError("Status has to be to do, in progress, waiting, or done.");
  }
  return value as Status;
}

function cleanLasso(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new UserFacingError("The Lasso event id has to be text.");
  const trimmed = value.trim();
  if (/^\d{1,12}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const match = parsed.pathname.match(/\/events\/(\d{1,12})(?=\/|$)/i);
    if (match?.[1]) return match[1];
  } catch {
    // A bare id is the usual value. A full event URL is accepted above.
  }
  throw new UserFacingError("That Lasso event id should be the number from the event page.");
}

function cleanDeal(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !DEAL_ID.test(value.trim())) {
    throw new UserFacingError("That CRM deal id is not valid.");
  }
  return value.trim();
}

function cleanSlackRecord(value: string): string {
  const id = value.trim();
  if (!SLACK_RECORD.test(id)) throw new UserFacingError("That Slack record id is not valid.");
  return id;
}

export function parseCreateBody(body: Record<string, unknown>, actor: string): NewTaskInput {
  return {
    actor,
    title: cleanTitle(body.title),
    notes: "notes" in body ? cleanNotes(body.notes) : "",
    assignee: "assignee" in body ? cleanOptionalEmail(body.assignee) : actor,
    dueDate: "dueDate" in body ? cleanDue(body.dueDate) : null,
    priority: "priority" in body ? cleanPriority(body.priority) : "normal",
    status: "status" in body ? cleanStatus(body.status) : "todo",
    list: "list" in body ? cleanList(body.list) : "Inbox",
    lassoEventId: "lassoEventId" in body ? cleanLasso(body.lassoEventId) : null,
    crmDealId: "crmDealId" in body ? cleanDeal(body.crmDealId) : null,
  };
}

export function parsePatchBody(body: Record<string, unknown>): NativeTaskPatch {
  const patch: NativeTaskPatch = {};
  if ("title" in body) patch.title = cleanTitle(body.title);
  if ("notes" in body) patch.notes = cleanNotes(body.notes);
  if ("assignee" in body) patch.assignee = cleanOptionalEmail(body.assignee);
  if ("dueDate" in body) patch.dueDate = cleanDue(body.dueDate);
  if ("priority" in body) patch.priority = cleanPriority(body.priority);
  if ("status" in body) patch.status = cleanStatus(body.status);
  if ("list" in body) patch.list = cleanList(body.list);
  if ("lassoEventId" in body) patch.lassoEventId = cleanLasso(body.lassoEventId);
  if ("crmDealId" in body) patch.crmDealId = cleanDeal(body.crmDealId);
  if (Object.keys(patch).length === 0) throw new UserFacingError("Nothing to save.");
  return patch;
}

function text(value: string | null | undefined): string | null {
  return value == null || value === "" ? null : value;
}

function taskChanges(before: NativeTask | null, after: NativeTask): TaskChange[] {
  const rows: TaskChange[] = [];
  const fields: (keyof Pick<NativeTask, "title" | "notes" | "assignee" | "dueDate" | "priority" | "status" | "list" | "completedAt" | "slackRecordId">)[] = [
    "title",
    "notes",
    "assignee",
    "dueDate",
    "priority",
    "status",
    "list",
    "completedAt",
    "slackRecordId",
  ];
  for (const field of fields) {
    const from = text(before ? before[field] : null);
    const to = text(after[field]);
    if (from !== to) rows.push({ field, from, to });
  }
  const fromLasso = before?.links.lassoEventId ?? null;
  const toLasso = after.links.lassoEventId;
  if (fromLasso !== toLasso) rows.push({ field: "lassoEventId", from: fromLasso, to: toLasso });
  const fromDeal = before?.links.crmDealId ?? null;
  const toDeal = after.links.crmDealId;
  if (fromDeal !== toDeal) rows.push({ field: "crmDealId", from: fromDeal, to: toDeal });
  return rows.map((row) => ({
    ...row,
    from: row.from && row.from.length > 500 ? `${row.from.slice(0, 500)}…` : row.from,
    to: row.to && row.to.length > 500 ? `${row.to.slice(0, 500)}…` : row.to,
  }));
}

function auditAction(before: NativeTask | null, after: NativeTask, source: "create" | "import" | "update"): TaskAuditAction {
  if (!before) return source === "import" ? "import" : "create";
  if (before.status !== "done" && after.status === "done") return "complete";
  if (before.status === "done" && after.status !== "done") return "reopen";
  return "update";
}

function parseTask(raw: string | null): NativeTask | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as NativeTask;
    if (!value || typeof value.id !== "string" || typeof value.title !== "string" || typeof value.version !== "number") return null;
    if (!value.links) value.links = { lassoEventId: null, crmDealId: null };
    return value;
  } catch {
    return null;
  }
}

function parseList(raw: string | null): TaskListRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as TaskListRecord;
    if (!value || typeof value.name !== "string" || !Array.isArray(value.members) || typeof value.version !== "number") return null;
    return value;
  } catch {
    return null;
  }
}

function parseAudit(raw: string): TaskAuditEntry | null {
  try {
    const value = JSON.parse(raw) as TaskAuditEntry;
    if (!value || typeof value.at !== "string" || typeof value.actor !== "string" || !Array.isArray(value.changes)) return null;
    return value;
  } catch {
    return null;
  }
}

async function writeRecord(input: {
  key: string;
  expectedVersion: number;
  value: string;
  indexKey?: string;
  indexMember?: string;
  auditKey?: string;
  auditEntry?: string;
  aliasKey?: string;
  aliasValue?: string;
}): Promise<"ok" | "conflict" | "occupied"> {
  const result = await store.swap(input);
  return result.ok ? "ok" : result.reason;
}

export async function readNativeTask(id: string): Promise<NativeTask | null> {
  if (!TASK_ID.test(id)) return null;
  return parseTask(await store.get(taskRecordKey(id)));
}

export async function readTaskAudit(id: string): Promise<TaskAuditEntry[]> {
  const rows = await store.lrange(taskAuditKey(id), 0, -1);
  return rows.flatMap((row) => {
    const entry = parseAudit(row);
    return entry ? [entry] : [];
  });
}

export async function readAllTasks(): Promise<NativeTask[]> {
  const ids = await store.smembers(taskIndexKey());
  const tasks = await Promise.all(ids.map((id) => readNativeTask(id)));
  return tasks.flatMap((task) => (task ? [task] : []));
}

export async function readAllLists(): Promise<TaskListRecord[]> {
  const ids = await store.smembers(taskListIndexKey());
  const lists = await Promise.all(ids.map(async (id) => parseList(await store.get(`${PREFIX}list:${id}`))));
  return lists.flatMap((list) => (list ? [list] : []));
}

export function taskDirectory(): { email: string; name: string }[] {
  const rows: { email: string; name: string }[] = [
    { email: "fetcho@fdcav.com", name: "Eric Fetcho" },
    { email: "fetcho@firstduecom.com", name: "Eric Fetcho" },
  ];
  for (const account of ACCOUNT_GRANTS) rows.push({ email: account.email, name: account.name });
  for (const email of PERMISSION_GRANTS[TASKS_NATIVE].emails ?? []) {
    const normalized = email.trim().toLowerCase();
    if (normalized && !rows.some((row) => row.email === normalized)) rows.push({ email: normalized, name: normalized });
  }
  return rows;
}

export async function ensureList(name: string, now = new Date()): Promise<void> {
  const display = cleanList(name);
  const key = taskListKey(display);
  if (await store.get(key)) return;
  const record: TaskListRecord = { name: display, members: [], updatedAt: stamp(now), version: 1 };
  await writeRecord({
    key,
    expectedVersion: 0,
    value: JSON.stringify(record),
    indexKey: taskListIndexKey(),
    indexMember: encodeURIComponent(normalizeListName(display)),
  });
}

function withPatch(task: NativeTask, patch: NativeTaskPatch, now: string): NativeTask {
  const next: NativeTask = { ...task, links: { ...task.links }, updatedAt: now, version: task.version + 1 };
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.assignee !== undefined) next.assignee = patch.assignee;
  if (patch.dueDate !== undefined) next.dueDate = patch.dueDate;
  if (patch.priority !== undefined) next.priority = patch.priority;
  if (patch.status !== undefined) {
    next.status = patch.status;
    if (patch.status === "done") next.completedAt = task.status === "done" ? task.completedAt : now;
    else if (task.status === "done") next.completedAt = null;
  }
  if (patch.list !== undefined) next.list = patch.list;
  if (patch.lassoEventId !== undefined) next.links.lassoEventId = patch.lassoEventId;
  if (patch.crmDealId !== undefined) next.links.crmDealId = patch.crmDealId;
  return next;
}

export async function createNativeTask(input: NewTaskInput): Promise<NativeTask> {
  const actor = cleanEmail(input.actor, "Created by");
  const now = stamp(input.now);
  const slackRecordId = input.slackRecordId ? cleanSlackRecord(input.slackRecordId) : null;
  const id = input.id ?? `nt_${randomBytes(9).toString("hex")}`;
  if (!TASK_ID.test(id)) throw new UserFacingError("That task id is not valid.");
  const list = cleanList(input.list ?? "Inbox");
  await ensureList(list, input.now);
  const task: NativeTask = {
    id,
    title: cleanTitle(input.title),
    notes: cleanNotes(input.notes ?? ""),
    assignee: input.assignee === undefined ? actor : cleanOptionalEmail(input.assignee),
    createdBy: actor,
    dueDate: cleanDue(input.dueDate ?? null),
    priority: input.priority ?? "normal",
    status: input.status ?? "todo",
    list,
    links: {
      lassoEventId: cleanLasso(input.lassoEventId ?? null),
      crmDealId: cleanDeal(input.crmDealId ?? null),
    },
    createdAt: now,
    updatedAt: now,
    completedAt: (input.status ?? "todo") === "done" ? now : null,
    slackRecordId,
    version: 1,
  };
  if (!PRIORITIES.includes(task.priority) || !STATUSES.includes(task.status)) {
    throw new UserFacingError("That task could not be saved.");
  }
  const entry: TaskAuditEntry = {
    at: now,
    actor,
    action: auditAction(null, task, input.source ?? "create"),
    changes: taskChanges(null, task),
  };
  let attemptId = id;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const record = attemptId === task.id ? task : { ...task, id: attemptId };
    const result = await writeRecord({
      key: taskRecordKey(record.id),
      expectedVersion: 0,
      value: JSON.stringify(record),
      indexKey: taskIndexKey(),
      indexMember: record.id,
      auditKey: taskAuditKey(record.id),
      auditEntry: JSON.stringify(entry),
      aliasKey: slackRecordId ? taskSlackKey(slackRecordId) : undefined,
      aliasValue: slackRecordId ? record.id : undefined,
    });
    if (result === "ok") return record;
    if (result === "occupied") throw new UserFacingError("That Slack task was already imported.", 409);
    if (input.id) throw new UserFacingError("That task was already imported.", 409);
    attemptId = `nt_${randomBytes(9).toString("hex")}`;
  }
  throw new UserFacingError("That task could not be saved. Try again.", 409);
}

export async function updateNativeTask(id: string, actorEmail: string, patch: NativeTaskPatch, now = new Date()): Promise<NativeTask> {
  if (!TASK_ID.test(id)) throw new UserFacingError("That task was not found.", 404);
  const actor = cleanEmail(actorEmail, "Saved by");
  const when = stamp(now);
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const current = await readNativeTask(id);
    if (!current) throw new UserFacingError("That task was not found.", 404);
    const next = withPatch(current, patch, when);
    const changes = taskChanges(current, next);
    if (changes.length === 0) return current;
    next.version = current.version + 1;
    if (patch.list) await ensureList(next.list, now);
    const entry: TaskAuditEntry = {
      at: when,
      actor,
      action: auditAction(current, next, "update"),
      changes,
    };
    const result = await writeRecord({
      key: taskRecordKey(id),
      expectedVersion: current.version,
      value: JSON.stringify(next),
      indexKey: taskIndexKey(),
      indexMember: id,
      auditKey: taskAuditKey(id),
      auditEntry: JSON.stringify(entry),
    });
    if (result === "ok") return next;
  }
  throw new UserFacingError("Someone else saved that task. Refresh and try again.", 409);
}

export async function shareTaskList(name: string, members: readonly string[], actorEmail: string, now = new Date()): Promise<TaskListRecord> {
  const actor = cleanEmail(actorEmail, "Saved by");
  const display = cleanList(name);
  const key = taskListKey(display);
  const when = stamp(now);
  const nextMembers = [...new Set(members.map((member) => cleanEmail(member, "List member")))];
  await ensureList(display, now);
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const current = parseList(await store.get(key));
    if (!current) throw new UserFacingError("That list was not found.", 404);
    const next: TaskListRecord = { ...current, name: current.name || display, members: nextMembers, updatedAt: when, version: current.version + 1 };
    if (current.members.join("\n") === nextMembers.join("\n")) return current;
    const result = await writeRecord({
      key,
      expectedVersion: current.version,
      value: JSON.stringify(next),
      indexKey: taskListIndexKey(),
      indexMember: encodeURIComponent(normalizeListName(display)),
      auditKey: taskAuditKey(`list_${encodeURIComponent(normalizeListName(display))}`),
      auditEntry: JSON.stringify({
        at: when,
        actor,
        action: "update",
        changes: [{ field: "members", from: current.members.join(", ") || null, to: nextMembers.join(", ") || null }],
      } satisfies TaskAuditEntry),
    });
    if (result === "ok") return next;
  }
  throw new UserFacingError("Someone else saved that list. Refresh and try again.", 409);
}

export function taskPeople(tasks: readonly NativeTask[]): { email: string; name: string }[] {
  const rows = taskDirectory();
  for (const task of tasks) {
    if (task.assignee && !rows.some((row) => row.email === task.assignee)) rows.push({ email: task.assignee, name: task.assignee });
  }
  return rows;
}

export async function loadNativeBoard(viewer: { email: string; name: string; owner: boolean }, today: string): Promise<NativeBoard> {
  const [tasks, lists] = await Promise.all([readAllTasks(), readAllLists()]);
  const visible = tasks.filter((task) => canSeeTask(task, viewer, lists)).sort(compareByDue);
  const visibleLists = viewer.owner
    ? lists
    : lists.filter(
        (list) =>
          list.members.some((member) => member === viewer.email) ||
          visible.some((task) => normalizeListName(task.list) === normalizeListName(list.name)),
      );
  return {
    today,
    viewer,
    mine: viewer.owner ? ownerEmails() : [viewer.email],
    tasks: visible,
    lists: visibleLists.map((list) => ({ name: list.name, members: list.members })),
    people: taskPeople(visible),
  };
}

export async function visibleTask(id: string, viewer: TaskViewer): Promise<NativeTask> {
  const task = await readNativeTask(id);
  if (!task) throw new UserFacingError("That task was not found.", 404);
  const lists = await readAllLists();
  if (!canSeeTask(task, viewer, lists)) throw new UserFacingError("That task was not found.", 404);
  return task;
}

export function viewerCanSee(task: NativeTask, viewer: TaskViewer, lists: readonly TaskListRecord[]): boolean {
  return canSeeTask(task, viewer, lists);
}

export function mineIncludes(task: NativeTask, emails: readonly string[]): boolean {
  return assignedTo(task, emails);
}
