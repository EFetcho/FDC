import { UserFacingError } from "../errors";
import { addDays, civilWeekday } from "../time";

/** Inbox list in the firstduecom Slack workspace. Override with SLACK_LIST_ID. */
export const DEFAULT_LIST_ID = "F0CKKC1R2DV";
/** AV To Do list. New tasks default here when the app can open it. */
export const AV_TO_DO_LIST_ID = "F0CKUGF90HZ";
export const AV_TO_DO_LIST_NAME = "AV To Do";
export const DEFAULT_TEAM_ID = "T08L8K3088L";
export const SLACK_WORKSPACE_HOST = "firstduecom.slack.com";

export const REQUIRED_SCOPES = ["lists:read", "lists:write", "users:read"] as const;

export type SelectOption = { id: string; label: string };

export type SelectColumn = {
  id: string;
  name: string;
  options: SelectOption[];
};

export type TaskSchema = {
  listId: string;
  listName: string;
  titleColumnId: string | null;
  dueColumnId: string | null;
  dueFallbackColumnId: string | null;
  assigneeColumnId: string | null;
  assigneeFallbackColumnId: string | null;
  /** Text column also named Assignee. Slack shows a person here as a mention. */
  assigneeTextColumnId: string | null;
  completedColumnId: string | null;
  /** Extra checkbox named Done or Complete, separate from Slack's built-in Completed column. */
  doneCheckboxColumnId: string | null;
  notesColumnId: string | null;
  priority: SelectColumn | null;
  status: SelectColumn | null;
  assigneeNotifies: boolean;
};

export type DueSource = "canonical" | "fallback" | "none";

export type Task = {
  id: string;
  title: string;
  notes: string;
  dueDate: string | null;
  dueSource: DueSource;
  assigneeId: string | null;
  assigneeSource: DueSource;
  completed: boolean;
  priorityIds: string[];
  statusIds: string[];
  parentId: string | null;
  slackUrl: string;
};

export type Member = {
  id: string;
  name: string;
  active: boolean;
};

export type TasksBoard = {
  today: string;
  demo: boolean;
  tasks: Task[];
  members: Member[];
  lists: SlackListChoice[];
  schema: TaskSchema;
  error: string | null;
  warning: string | null;
  steps: string[];
  canWrite: boolean;
  canAssign: boolean;
};

export type TaskPatch = {
  title?: string;
  notes?: string;
  dueDate?: string | null;
  assigneeId?: string | null;
  completed?: boolean;
};

export type SlackListChoice = { id: string; name: string };

export type NewTaskInput = {
  title: string;
  notes: string;
  dueDate: string | null;
  assigneeId: string | null;
  listId: string | null;
};

export const TASK_GROUPS = [
  { id: "overdue", label: "Overdue", hint: "Past due" },
  { id: "today", label: "Today", hint: "Due today" },
  { id: "week", label: "This week", hint: "Through Sunday" },
  { id: "later", label: "Later", hint: "After this week" },
  { id: "none", label: "No date", hint: "No due date" },
] as const;

export type TaskGroupId = (typeof TASK_GROUPS)[number]["id"];

export type CompletionFilter = "open" | "any" | "done";

export type TaskFilters = {
  text: string;
  assignee: string;
  priority: string;
  status: string;
  completion: CompletionFilter;
};

type RawChoice = { value?: unknown; label?: unknown; id?: unknown };

type RawColumn = {
  id?: unknown;
  name?: unknown;
  key?: unknown;
  type?: unknown;
  is_primary_column?: unknown;
  options?: { choices?: unknown; notify_users?: unknown } | null;
};

export type RawField = {
  key?: unknown;
  column_id?: unknown;
  value?: unknown;
  text?: unknown;
  rich_text?: unknown;
  date?: unknown;
  user?: unknown;
  checkbox?: unknown;
  select?: unknown;
};

export type RawItem = {
  id?: unknown;
  fields?: unknown;
  parent_record_id?: unknown;
  archived?: unknown;
};

const DUE_BUILTIN = ["todo_due_date", "due_date"];
const ASSIGNEE_BUILTIN = ["todo_assignee", "assignee"];
const DONE_BUILTIN = ["todo_completed", "completed"];

export function slackListId(): string {
  const configured = process.env.SLACK_LIST_ID?.trim();
  const value = configured || DEFAULT_LIST_ID;
  if (!/^F[A-Z0-9]+$/.test(value)) return DEFAULT_LIST_ID;
  return value;
}

export function slackTeamId(): string {
  const configured = process.env.SLACK_TEAM_ID?.trim();
  const value = configured || DEFAULT_TEAM_ID;
  if (!/^T[A-Z0-9]+$/.test(value)) return DEFAULT_TEAM_ID;
  return value;
}

export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isSlackUserId(value: string): boolean {
  return /^[UW][A-Z0-9]{6,}$/.test(value);
}

export function isTaskId(value: string): boolean {
  return /^Rec[A-Z0-9]{6,}$/.test(value) || /^demo-[a-z0-9]{6,}$/.test(value);
}

export function isListId(value: string): boolean {
  return /^F[A-Z0-9]+$/.test(value);
}

/** Prefer the list named AV To Do, then its known id, then the first list the app can open. */
export function preferredListId(lists: SlackListChoice[]): string {
  const named = lists.find((list) => list.name.trim().toLowerCase() === AV_TO_DO_LIST_NAME.toLowerCase());
  if (named) return named.id;
  const known = lists.find((list) => list.id === AV_TO_DO_LIST_ID);
  if (known) return known.id;
  return lists[0]?.id || AV_TO_DO_LIST_ID;
}

export function slackRecordUrl(teamId: string, listId: string, itemId: string): string {
  return `https://${SLACK_WORKSPACE_HOST}/lists/${teamId}/${listId}?record_id=${encodeURIComponent(itemId)}`;
}

/** Sunday on or after this civil date. Weeks run Monday through Sunday. */
export function weekEndSunday(today: string): string {
  const weekday = civilWeekday(today);
  if (weekday === 0) return today;
  return addDays(today, 7 - weekday);
}

export function taskGroup(dueDate: string | null, today: string): TaskGroupId {
  if (!dueDate) return "none";
  if (dueDate < today) return "overdue";
  if (dueDate === today) return "today";
  if (dueDate <= weekEndSunday(today)) return "week";
  return "later";
}

export function setupSteps(): string[] {
  return [
    "Open https://api.slack.com/apps and select the Slack app that owns the dashboard bot (the same app as SLACK_BOT_TOKEN).",
    "Open OAuth & Permissions. Under Bot Token Scopes, add lists:read, lists:write, and users:read. Leave the scopes the CRM reminders already use in place.",
    "Reinstall the app to the firstduecom workspace (team T08L8K3088L) and approve the new scopes.",
    "If Slack shows a new Bot User OAuth Token, copy it. In Vercel, open project fdc-dashboard → Settings → Environment Variables and update SLACK_BOT_TOKEN for Production and Preview.",
    "Leave SLACK_LIST_ID unset to use the Inbox list F0CKKC1R2DV. Set SLACK_LIST_ID only if that list id changes. SLACK_TEAM_ID defaults to T08L8K3088L.",
    "In Slack, open the Inbox list and share it with this app so the bot can read and edit items.",
    "Redeploy fdc-dashboard so the site picks up the token. This page does not post Slack messages.",
  ];
}

export function signedInPath(next: string | undefined | null): "/tasks" | "/crm" {
  return next === "/tasks" ? "/tasks" : "/crm";
}

export function signedOutPath(next: string | undefined | null): "/tasks/login" | "/warehouse/login" | "/crm/login" {
  if (next === "/tasks" || next === "/tasks/login") return "/tasks/login";
  if (next === "/warehouse/login") return "/warehouse/login";
  return "/crm/login";
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asColumns(schema: unknown): RawColumn[] {
  if (!Array.isArray(schema)) return [];
  return schema.filter((item): item is RawColumn => Boolean(item) && typeof item === "object");
}

function columnId(column: RawColumn): string {
  return textOf(column.id);
}

function columnType(column: RawColumn): string {
  return textOf(column.type);
}

function columnLabel(column: RawColumn): string {
  return `${textOf(column.name)} ${textOf(column.key)}`.trim();
}

function firstType(columns: RawColumn[], types: string[]): RawColumn | null {
  for (const type of types) {
    const found = columns.find((column) => columnType(column) === type);
    if (found) return found;
  }
  return null;
}

function preferName(columns: RawColumn[], pattern: RegExp): RawColumn | null {
  return columns.find((column) => pattern.test(columnLabel(column))) ?? columns[0] ?? null;
}

function selectColumn(column: RawColumn | null): SelectColumn | null {
  if (!column || !columnId(column)) return null;
  const choices = Array.isArray(column.options?.choices) ? column.options?.choices : [];
  const options: SelectOption[] = [];
  for (const choice of choices) {
    if (!choice || typeof choice !== "object") continue;
    const row = choice as RawChoice;
    const id = textOf(row.value) || textOf(row.id);
    const label = textOf(row.label) || textOf(row.value) || id;
    if (!id || !label) continue;
    options.push({ id, label });
  }
  const name = textOf(column.name) || "Status";
  return { id: columnId(column), name, options };
}

function isDoneCheckbox(column: RawColumn): boolean {
  return columnType(column) === "checkbox" && /done|complete/i.test(columnLabel(column));
}

function pickNotes(columns: RawColumn[], title: RawColumn | null): RawColumn | null {
  const pool = columns.filter((column) => column !== title && (columnType(column) === "rich_text" || columnType(column) === "text"));
  return (
    pool.find((column) => /note|detail|description|comment/i.test(columnLabel(column))) ??
    pool.find((column) => columnType(column) === "rich_text") ??
    null
  );
}

export function resolveSchema(schema: unknown, listId: string, listName: string): TaskSchema {
  const columns = asColumns(schema).filter((column) => columnId(column));
  const title =
    columns.find((column) => column.is_primary_column === true) ??
    columns.find((column) => columnType(column) === "text") ??
    columns.find((column) => columnType(column) === "rich_text") ??
    null;
  const due = firstType(columns, DUE_BUILTIN);
  const dueFallback = preferName(
    columns.filter((column) => column !== due && columnType(column) === "date"),
    /due/i,
  );
  const assignee = firstType(columns, ASSIGNEE_BUILTIN);
  const assigneeFallback = preferName(
    columns.filter((column) => column !== assignee && columnType(column) === "user"),
    /assign|owner|people/i,
  );
  const completed =
    firstType(columns, DONE_BUILTIN) ??
    columns.find((column) => isDoneCheckbox(column)) ??
    null;
  const doneCheckbox = columns.find((column) => column !== completed && isDoneCheckbox(column)) ?? null;
  const selects = columns.filter((column) => columnType(column) === "select" || columnType(column) === "multi_select");
  const priority = selects.find((column) => /priorit/i.test(columnLabel(column))) ?? null;
  const status =
    selects.find((column) => column !== priority && /status|stage/i.test(columnLabel(column))) ??
    (priority ? null : selects.length === 1 ? selects[0] : null);
  const notes = pickNotes(columns, title);
  const assigneeText = columns.find((column) => {
    if (column === title || column === notes || column === assignee || column === assigneeFallback) return false;
    const type = columnType(column);
    if (type !== "text" && type !== "rich_text") return false;
    return /assign/i.test(columnLabel(column));
  });
  return {
    listId,
    listName: listName || "Inbox",
    titleColumnId: title ? columnId(title) : null,
    dueColumnId: due ? columnId(due) : null,
    dueFallbackColumnId: dueFallback ? columnId(dueFallback) : null,
    assigneeColumnId: assignee ? columnId(assignee) : null,
    assigneeFallbackColumnId: assigneeFallback ? columnId(assigneeFallback) : null,
    assigneeTextColumnId: assigneeText ? columnId(assigneeText) : null,
    completedColumnId: completed ? columnId(completed) : null,
    doneCheckboxColumnId: doneCheckbox ? columnId(doneCheckbox) : null,
    notesColumnId: notes ? columnId(notes) : null,
    priority: selectColumn(priority),
    status: selectColumn(status),
    assigneeNotifies: assignee?.options?.notify_users === true,
  };
}

export function schemaFromListPayload(payload: unknown): { schema: unknown; name: string } {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const list = (root.list && typeof root.list === "object" ? root.list : root.file && typeof root.file === "object" ? root.file : root) as Record<string, unknown>;
  const meta = list.list_metadata && typeof list.list_metadata === "object" ? (list.list_metadata as Record<string, unknown>) : null;
  const name = textOf(list.title) || textOf(list.name) || "Inbox";
  return { schema: meta?.schema ?? list.schema ?? [], name };
}

function fieldsOf(item: RawItem): RawField[] {
  if (!Array.isArray(item.fields)) return [];
  return item.fields.filter((field): field is RawField => Boolean(field) && typeof field === "object");
}

function fieldFor(item: RawItem, columnId: string | null): RawField | null {
  if (!columnId) return null;
  return fieldsOf(item).find((field) => textOf(field.column_id) === columnId) ?? null;
}

function walkRich(node: unknown, parts: string[]): void {
  if (!node || typeof node !== "object") return;
  const record = node as { type?: unknown; text?: unknown; user_id?: unknown; elements?: unknown };
  if (record.type === "user" && typeof record.user_id === "string" && isSlackUserId(record.user_id)) {
    parts.push(`<@${record.user_id}>`);
  } else if (typeof record.text === "string") {
    parts.push(record.text);
  }
  if (!Array.isArray(record.elements)) return;
  for (const child of record.elements) walkRich(child, parts);
  if (record.type === "rich_text_section") parts.push("\n");
}

function mentionPattern(): RegExp {
  return /<@([UW][A-Z0-9]{6,})>/g;
}

/** Show a Slack mention token as @Name. Unknown people stay as @ plus the raw id. */
export function formatMentions(text: string, nameFor: (id: string) => string | null | undefined): string {
  return text.replace(mentionPattern(), (_match, id: string) => `@${nameFor(id)?.trim() || id}`);
}

/** Put mention tokens back after a title or note was edited with names showing. */
export function restoreMentions(edited: string, original: string, nameFor: (id: string) => string | null | undefined): string {
  if (edited === original) return original;
  if (edited === formatMentions(original, nameFor)) return original;
  const labels = new Map<string, string>();
  for (const match of original.matchAll(mentionPattern())) {
    const id = match[1];
    const label = `@${nameFor(id)?.trim() || id}`;
    const token = `<@${id}>`;
    if (label !== token) labels.set(label, token);
  }
  let next = edited;
  const ordered = [...labels.entries()].sort((left, right) => right[0].length - left[0].length);
  for (const [label, token] of ordered) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    next = next.replace(new RegExp(`${escaped}(?![\\p{L}\\p{N}_])`, "gu"), () => token);
  }
  return next;
}

export function plainFromField(field: RawField | null): string {
  if (!field) return "";
  const parts: string[] = [];
  if (Array.isArray(field.rich_text)) {
    for (const block of field.rich_text) walkRich(block, parts);
  }
  const rich = parts.join("").replace(/\n{3,}/g, "\n\n").trim();
  if (rich) return rich;
  if (typeof field.text === "string" && field.text.trim()) return field.text.replace(/[*_~]/g, "").trim();
  if (typeof field.value === "string" && field.value.trim() && !field.value.trim().startsWith("[")) return field.value.trim();
  return "";
}

export function readDate(field: RawField | null): string | null {
  if (!field) return null;
  const candidate = Array.isArray(field.date) ? field.date[0] : field.value;
  return typeof candidate === "string" && isDateKey(candidate) ? candidate : null;
}

export function readUsers(field: RawField | null): string[] {
  if (!field) return [];
  if (Array.isArray(field.user)) return field.user.filter((id): id is string => typeof id === "string" && isSlackUserId(id));
  if (typeof field.value === "string" && isSlackUserId(field.value)) return [field.value];
  return [];
}

function mentionIds(text: string): string[] {
  return [...text.matchAll(/<@([UW][A-Z0-9]{6,})>/g)].map((match) => match[1]).filter((id) => isSlackUserId(id));
}

/** People stored as mentions on the text Assignee column. */
export function readMentionedUsers(field: RawField | null): string[] {
  if (!field) return [];
  const ids: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const record = node as { type?: unknown; user_id?: unknown; text?: unknown; elements?: unknown };
    if (record.type === "user" && typeof record.user_id === "string" && isSlackUserId(record.user_id)) ids.push(record.user_id);
    if (typeof record.text === "string") ids.push(...mentionIds(record.text));
    if (Array.isArray(record.elements)) {
      for (const child of record.elements) walk(child);
    }
  };
  if (Array.isArray(field.rich_text)) {
    for (const block of field.rich_text) walk(block);
  }
  if (typeof field.text === "string") ids.push(...mentionIds(field.text));
  return ids;
}

export function readChecked(field: RawField | null): boolean {
  if (!field) return false;
  if (field.checkbox === true) return true;
  if (Array.isArray(field.checkbox) && field.checkbox[0] === true) return true;
  return field.value === true;
}

export function readSelect(field: RawField | null): string[] {
  if (!field) return [];
  if (Array.isArray(field.select)) return field.select.filter((id): id is string => typeof id === "string" && id.length > 0);
  if (typeof field.value === "string" && field.value.trim() && !field.value.trim().startsWith("[")) return [field.value.trim()];
  return [];
}

export function parseItem(item: RawItem, schema: TaskSchema, teamId: string): Task | null {
  const id = textOf(item.id);
  if (!id || item.archived === true) return null;
  const dueCanonical = readDate(fieldFor(item, schema.dueColumnId));
  const dueFallback = readDate(fieldFor(item, schema.dueFallbackColumnId));
  const assigneeCanonical = readUsers(fieldFor(item, schema.assigneeColumnId))[0] ?? null;
  const assigneeFallback = readUsers(fieldFor(item, schema.assigneeFallbackColumnId))[0] ?? null;
  const assigneeText = readMentionedUsers(fieldFor(item, schema.assigneeTextColumnId))[0] ?? null;
  const title = plainFromField(fieldFor(item, schema.titleColumnId));
  return {
    id,
    title: title || "Untitled",
    notes: plainFromField(fieldFor(item, schema.notesColumnId)),
    dueDate: dueCanonical ?? dueFallback,
    dueSource: dueCanonical ? "canonical" : dueFallback ? "fallback" : "none",
    assigneeId: assigneeCanonical ?? assigneeFallback ?? assigneeText,
    assigneeSource: assigneeCanonical ? "canonical" : assigneeFallback || assigneeText ? "fallback" : "none",
    completed: readChecked(fieldFor(item, schema.completedColumnId)) || readChecked(fieldFor(item, schema.doneCheckboxColumnId)),
    priorityIds: readSelect(fieldFor(item, schema.priority?.id ?? null)),
    statusIds: readSelect(fieldFor(item, schema.status?.id ?? null)),
    parentId: textOf(item.parent_record_id) || null,
    slackUrl: slackRecordUrl(teamId, schema.listId, id),
  };
}

/** Slack renders a person when the rich text element is type "user", not a literal <@U…> string. */
export function assigneeMentionBlocks(userId: string | null): unknown[] {
  if (!userId) return richTextBlocks("");
  return [
    {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [{ type: "user", user_id: userId }],
        },
      ],
    },
  ];
}

export function richTextBlocks(text: string): unknown[] {
  return [
    {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: text ? [{ type: "text", text }] : [],
        },
      ],
    },
  ];
}

function presentIds(ids: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function cellsForUpdate(rowId: string, schema: TaskSchema, patch: TaskPatch): Record<string, unknown>[] {
  const cells: Record<string, unknown>[] = [];
  if (patch.title != null) {
    if (!schema.titleColumnId) throw new UserFacingError("This list has no title column.");
    cells.push({ row_id: rowId, column_id: schema.titleColumnId, rich_text: richTextBlocks(patch.title) });
  }
  if (patch.notes != null) {
    if (!schema.notesColumnId) throw new UserFacingError("This list has no Notes column. Add a rich text column named Notes in Slack.");
    cells.push({ row_id: rowId, column_id: schema.notesColumnId, rich_text: richTextBlocks(patch.notes) });
  }
  if (patch.dueDate !== undefined) {
    const columnIds = presentIds([schema.dueColumnId, schema.dueFallbackColumnId]);
    if (columnIds.length === 0) throw new UserFacingError("This list has no due date column.");
    const date = patch.dueDate ? [patch.dueDate] : [];
    for (const columnId of columnIds) cells.push({ row_id: rowId, column_id: columnId, date });
  }
  if (patch.assigneeId !== undefined) {
    const columnId = schema.assigneeColumnId ?? schema.assigneeFallbackColumnId;
    if (!columnId && !schema.assigneeTextColumnId) throw new UserFacingError("This list has no assignee column.");
    if (columnId) cells.push({ row_id: rowId, column_id: columnId, user: patch.assigneeId ? [patch.assigneeId] : [] });
    if (schema.assigneeTextColumnId) {
      cells.push({ row_id: rowId, column_id: schema.assigneeTextColumnId, rich_text: assigneeMentionBlocks(patch.assigneeId) });
    }
  }
  if (patch.completed !== undefined) {
    const columnIds = presentIds([schema.completedColumnId, schema.doneCheckboxColumnId]);
    if (columnIds.length === 0) throw new UserFacingError("This list has no Done column.");
    for (const columnId of columnIds) cells.push({ row_id: rowId, column_id: columnId, checkbox: patch.completed });
  }
  return cells;
}

export function initialFields(schema: TaskSchema, input: NewTaskInput): Record<string, unknown>[] {
  return cellsForUpdate("new", schema, {
    title: input.title,
    ...(input.notes ? { notes: input.notes } : {}),
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
    ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
  })
    .filter((cell) => cell.column_id !== schema.assigneeTextColumnId)
    .map((cell) => {
      const field = { ...cell };
      delete field.row_id;
      return field;
    });
}

export function applyPatch(task: Task, patch: TaskPatch): Task {
  const next: Task = { ...task };
  if (patch.title != null) next.title = patch.title;
  if (patch.notes != null) next.notes = patch.notes;
  if (patch.dueDate !== undefined) {
    next.dueDate = patch.dueDate;
    next.dueSource = patch.dueDate ? "canonical" : "none";
  }
  if (patch.assigneeId !== undefined) {
    next.assigneeId = patch.assigneeId;
    next.assigneeSource = patch.assigneeId ? "canonical" : "none";
  }
  if (patch.completed !== undefined) next.completed = patch.completed;
  return next;
}

export function optionLabel(column: SelectColumn | null, id: string): string {
  return column?.options.find((option) => option.id === id)?.label ?? id;
}

export function filterTasks(
  tasks: Task[],
  filters: TaskFilters,
  nameOf: (id: string | null) => string,
  mentionName: (id: string) => string | null = () => null,
): Task[] {
  const needle = filters.text.trim().toLowerCase();
  return tasks.filter((task) => {
    if (filters.completion === "open" && task.completed) return false;
    if (filters.completion === "done" && !task.completed) return false;
    if (filters.assignee === "unassigned" && task.assigneeId) return false;
    if (filters.assignee !== "all" && filters.assignee !== "unassigned" && task.assigneeId !== filters.assignee) return false;
    if (filters.priority !== "all" && !task.priorityIds.includes(filters.priority)) return false;
    if (filters.status !== "all" && !task.statusIds.includes(filters.status)) return false;
    if (!needle) return true;
    const hay = [
      task.title,
      formatMentions(task.title, mentionName),
      task.notes,
      formatMentions(task.notes, mentionName),
      nameOf(task.assigneeId),
    ]
      .join("\n")
      .toLowerCase();
    return hay.includes(needle);
  });
}

export function sortTasks(tasks: Task[], group: TaskGroupId): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    if (group === "none") return a.title.localeCompare(b.title, "en");
    const byDate = (a.dueDate ?? "").localeCompare(b.dueDate ?? "");
    if (byDate !== 0) return byDate;
    return a.title.localeCompare(b.title, "en");
  });
}

function cleanTitle(value: unknown): string {
  if (typeof value !== "string") throw new UserFacingError("Enter a title.");
  const title = value.trim().replace(/\s+/g, " ");
  if (!title) throw new UserFacingError("Enter a title.");
  if (title.length > 300) throw new UserFacingError("That title is too long.");
  return title;
}

function cleanNotes(value: unknown): string {
  if (typeof value !== "string") throw new UserFacingError("Notes have to be text.");
  const notes = value.replace(/\r\n/g, "\n").trim();
  if (notes.length > 4000) throw new UserFacingError("Those notes are too long.");
  return notes;
}

function cleanDue(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && isDateKey(value)) return value;
  throw new UserFacingError("That due date is not a real date.");
}

function cleanAssignee(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && isSlackUserId(value)) return value;
  throw new UserFacingError("Choose a person from the list.");
}

export function parseTaskPatch(body: Record<string, unknown>): TaskPatch {
  const patch: TaskPatch = {};
  if ("title" in body) patch.title = cleanTitle(body.title);
  if ("notes" in body) patch.notes = cleanNotes(body.notes);
  if ("dueDate" in body) patch.dueDate = cleanDue(body.dueDate);
  if ("assigneeId" in body) patch.assigneeId = cleanAssignee(body.assigneeId);
  if ("completed" in body) {
    if (typeof body.completed !== "boolean") throw new UserFacingError("Done has to be yes or no.");
    patch.completed = body.completed;
  }
  if (Object.keys(patch).length === 0) throw new UserFacingError("Nothing to save.");
  return patch;
}

export function parseNewTask(body: Record<string, unknown>): NewTaskInput {
  const patch = parseTaskPatch({
    title: body.title,
    ...(body.notes != null && body.notes !== "" ? { notes: body.notes } : {}),
    ...(body.dueDate != null && body.dueDate !== "" ? { dueDate: body.dueDate } : {}),
    ...(body.assigneeId != null && body.assigneeId !== "" ? { assigneeId: body.assigneeId } : {}),
  });
  const listId = typeof body.listId === "string" && isListId(body.listId.trim()) ? body.listId.trim() : null;
  return {
    title: patch.title ?? "",
    notes: patch.notes ?? "",
    dueDate: patch.dueDate ?? null,
    assigneeId: patch.assigneeId ?? null,
    listId,
  };
}

export function emptySchema(listId = DEFAULT_LIST_ID): TaskSchema {
  return {
    listId,
    listName: "Inbox",
    titleColumnId: null,
    dueColumnId: null,
    dueFallbackColumnId: null,
    assigneeColumnId: null,
    assigneeFallbackColumnId: null,
    assigneeTextColumnId: null,
    completedColumnId: null,
    doneCheckboxColumnId: null,
    notesColumnId: null,
    priority: null,
    status: null,
    assigneeNotifies: false,
  };
}
