import { randomBytes } from "crypto";
import { demoMode } from "../config";
import { UserFacingError } from "../errors";
import { store } from "../store";
import { addDays } from "../time";
import {
  DEFAULT_LIST_ID,
  applyPatch,
  cellsForUpdate,
  emptySchema,
  initialFields,
  isSlackUserId,
  isTaskId,
  parseItem,
  resolveSchema,
  schemaFromListPayload,
  setupSteps,
  slackListId,
  slackRecordUrl,
  slackTeamId,
  type Member,
  type NewTaskInput,
  type RawItem,
  type Task,
  type TaskPatch,
  type TaskSchema,
  type TasksBoard,
} from "./schema";

const TASK_CACHE = "tasks:slack-inbox:v1";
const MEMBER_CACHE = "tasks:slack-members:v1";
const DEMO_KEY = "tasks:demo:v1";
const TASK_TTL_SECONDS = 45;
const MEMBER_TTL_SECONDS = 10 * 60;

type SlackFailure = { ok?: false; error?: string; needed?: string };

const ERIC = "U08L8K30V1A";

function token(): string | null {
  const value = process.env.SLACK_BOT_TOKEN?.trim();
  return value || null;
}

function slackError(body: SlackFailure, response: Response): UserFacingError {
  const code = body.error || `http_${response.status}`;
  const needed = body.needed?.split(",").map((scope) => scope.trim()).filter(Boolean) ?? [];
  if (code === "missing_scope") {
    const ask = needed.length > 0 ? needed.join(", ") : "lists:read, lists:write, and users:read";
    return new UserFacingError(`Slack refused the request because the bot token is missing ${ask}.`, 503);
  }
  if (code === "not_authed" || code === "invalid_auth" || code === "token_revoked" || code === "token_expired") {
    return new UserFacingError("Slack did not accept SLACK_BOT_TOKEN. Check the token on the fdc-dashboard project in Vercel.", 503);
  }
  if (code === "list_not_found" || code === "file_not_found" || code === "access_denied" || code === "no_permission" || code === "permission_denied") {
    return new UserFacingError("The Slack app cannot open the Inbox list. Share that list with the app, then refresh.", 403);
  }
  if (code === "ratelimited") return new UserFacingError("Slack is busy. Wait a moment and try again.", 429);
  return new UserFacingError(`Slack could not save that change (${code}). Try again.`, 502);
}

async function slackCall<T>(method: string, init: { method: "GET" | "POST"; body?: Record<string, unknown>; query?: Record<string, string> }): Promise<T> {
  const bot = token();
  if (!bot) throw new UserFacingError("Slack is not connected. Add SLACK_BOT_TOKEN on the fdc-dashboard project in Vercel.", 503);
  const url = new URL(`https://slack.com/api/${method}`);
  for (const [key, value] of Object.entries(init.query ?? {})) {
    if (value) url.searchParams.set(key, value);
  }
  let attempt = 0;
  while (true) {
    const response = await fetch(url, {
      method: init.method,
      headers: {
        authorization: `Bearer ${bot}`,
        ...(init.body ? { "content-type": "application/json; charset=utf-8" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    const data = (await response.json().catch(() => ({ ok: false, error: "invalid_json" }))) as T & SlackFailure;
    if (data.ok) return data;
    if (data.error === "ratelimited" && attempt < 1) {
      attempt += 1;
      const wait = Number(response.headers.get("retry-after") || "1");
      await new Promise((resolve) => setTimeout(resolve, Math.min(Math.max(wait, 1), 3) * 1000));
      continue;
    }
    throw slackError(data, response);
  }
}

function blankBoard(today: string, error: string | null, warning: string | null = null): TasksBoard {
  return {
    today,
    demo: false,
    tasks: [],
    members: [],
    schema: emptySchema(slackListId()),
    error,
    warning,
    steps: error || warning ? setupSteps() : [],
    canWrite: false,
    canAssign: false,
  };
}

async function readCache<T>(key: string): Promise<T | null> {
  try {
    const raw = await store.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeCache(key: string, value: unknown, ttl: number): Promise<void> {
  try {
    await store.set(key, JSON.stringify(value), ttl);
  } catch (error) {
    console.error("Task cache skipped", error instanceof Error ? error.message : error);
  }
}

export async function invalidateTaskCache(): Promise<void> {
  try {
    await store.del(TASK_CACHE);
  } catch (error) {
    console.error("Task cache clear skipped", error instanceof Error ? error.message : error);
  }
}

type ListPage = {
  ok: true;
  items?: RawItem[];
  list?: unknown;
  response_metadata?: { next_cursor?: string };
};

async function fetchList(): Promise<{ schema: TaskSchema; tasks: Task[] }> {
  const listId = slackListId();
  const teamId = slackTeamId();
  const items: RawItem[] = [];
  let schema = emptySchema(listId);
  let cursor = "";
  for (let page = 0; page < 20; page += 1) {
    const data = await slackCall<ListPage>("slackLists.items.list", {
      method: "POST",
      body: {
        list_id: listId,
        limit: 200,
        ...(cursor ? { cursor } : {}),
        ...(page === 0 ? { include_list: true } : {}),
      },
    });
    if (page === 0) {
      const extracted = schemaFromListPayload(data);
      schema = resolveSchema(extracted.schema, listId, extracted.name);
    }
    items.push(...(data.items ?? []));
    cursor = data.response_metadata?.next_cursor?.trim() ?? "";
    if (!cursor) break;
  }
  if (!schema.titleColumnId && items[0] && typeof items[0].id === "string") {
    const info = await slackCall<{ list?: unknown; item?: RawItem }>("slackLists.items.info", {
      method: "POST",
      body: { list_id: listId, id: items[0].id },
    });
    const extracted = schemaFromListPayload(info);
    const resolved = resolveSchema(extracted.schema, listId, extracted.name);
    if (resolved.titleColumnId) schema = resolved;
  }
  const tasks = items.flatMap((item) => {
    const parsed = parseItem(item, schema, teamId);
    return parsed ? [parsed] : [];
  });
  return { schema, tasks };
}

type UsersPage = {
  ok: true;
  members?: Array<{
    id?: string;
    name?: string;
    real_name?: string;
    deleted?: boolean;
    is_bot?: boolean;
    is_app_user?: boolean;
    profile?: { display_name?: string; display_name_normalized?: string; real_name?: string; real_name_normalized?: string };
  }>;
  response_metadata?: { next_cursor?: string };
};

function memberName(member: NonNullable<UsersPage["members"]>[number]): string {
  const profile = member.profile ?? {};
  return (
    profile.display_name_normalized ||
    profile.display_name ||
    profile.real_name_normalized ||
    profile.real_name ||
    member.real_name ||
    member.name ||
    member.id ||
    "Someone"
  ).trim();
}

async function fetchMembers(): Promise<Member[]> {
  const members: Member[] = [];
  let cursor = "";
  for (let page = 0; page < 20; page += 1) {
    const data = await slackCall<UsersPage>("users.list", {
      method: "GET",
      query: {
        limit: "200",
        team_id: slackTeamId(),
        ...(cursor ? { cursor } : {}),
      },
    });
    for (const member of data.members ?? []) {
      if (!member.id || !isSlackUserId(member.id)) continue;
      if (member.is_bot || member.is_app_user || member.id === "USLACKBOT") continue;
      members.push({ id: member.id, name: memberName(member), active: member.deleted !== true });
    }
    cursor = data.response_metadata?.next_cursor?.trim() ?? "";
    if (!cursor) break;
  }
  members.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
  return members;
}

async function members(fresh = false): Promise<Member[]> {
  if (!fresh) {
    const cached = await readCache<Member[]>(MEMBER_CACHE);
    if (cached) return cached;
  }
  const loaded = await fetchMembers();
  await writeCache(MEMBER_CACHE, loaded, MEMBER_TTL_SECONDS);
  return loaded;
}

function withAccess(board: Omit<TasksBoard, "canWrite" | "canAssign" | "members" | "warning" | "steps"> & { warning?: string | null }, people: Member[], warning: string | null): TasksBoard {
  const canAssign = Boolean(board.schema.assigneeColumnId || board.schema.assigneeFallbackColumnId) && people.some((person) => person.active);
  return {
    ...board,
    members: people,
    warning,
    steps: warning ? setupSteps() : [],
    canWrite: true,
    canAssign: canAssign && !warning,
  };
}

async function liveBoard(today: string, fresh: boolean): Promise<TasksBoard> {
  if (!token()) {
    return blankBoard(today, "Slack is not connected yet. The Inbox list is still the source of truth once the bot can read it.");
  }
  try {
    let loaded = fresh ? null : await readCache<{ schema: TaskSchema; tasks: Task[] }>(TASK_CACHE);
    if (!loaded) {
      loaded = await fetchList();
      await writeCache(TASK_CACHE, loaded, TASK_TTL_SECONDS);
    }
    let people: Member[] = [];
    let warning: string | null = null;
    try {
      people = await members(fresh);
    } catch (error) {
      warning = error instanceof UserFacingError ? error.message : "The people list could not be loaded.";
      console.error("Slack members failed", error instanceof Error ? error.message : error);
    }
    return withAccess({ today, demo: false, tasks: loaded.tasks, schema: loaded.schema, error: null }, people, warning);
  } catch (error) {
    const message = error instanceof UserFacingError ? error.message : "The Inbox list could not be loaded.";
    console.error("Slack list failed", error instanceof Error ? error.message : error);
    return blankBoard(today, message);
  }
}

function sampleSchema(): TaskSchema {
  return resolveSchema(
    [
      { id: "ColTitle", name: "Name", key: "name", type: "text", is_primary_column: true },
      { id: "ColDue", name: "Due date", key: "due_date_custom", type: "date" },
      { id: "ColTodoDue", name: "Due date", key: "todo_due_date", type: "todo_due_date" },
      { id: "ColPeople", name: "Assignee", key: "assignee_custom", type: "user" },
      { id: "ColTodoWho", name: "Assignee", key: "todo_assignee", type: "todo_assignee", options: { notify_users: false } },
      { id: "ColDone", name: "Done", key: "todo_completed", type: "todo_completed" },
      {
        id: "ColPriority",
        name: "Priority",
        key: "priority",
        type: "select",
        options: {
          choices: [
            { value: "high", label: "High" },
            { value: "normal", label: "Normal" },
            { value: "low", label: "Low" },
          ],
        },
      },
      {
        id: "ColStatus",
        name: "Status",
        key: "status",
        type: "select",
        options: {
          choices: [
            { value: "not_started", label: "Not started" },
            { value: "doing", label: "In progress" },
            { value: "waiting", label: "Waiting" },
          ],
        },
      },
      { id: "ColNotes", name: "Notes", key: "notes", type: "rich_text" },
    ],
    DEFAULT_LIST_ID,
    "Inbox",
  );
}

function sampleMembers(): Member[] {
  return [
    { id: ERIC, name: "Eric Fetcho", active: true },
    { id: "U01JORDAN", name: "Jordan Hale", active: true },
    { id: "U01PRIYAS", name: "Priya Shah", active: true },
  ];
}

function sampleTasks(today: string, schema: TaskSchema): Task[] {
  const link = (id: string) => slackRecordUrl(slackTeamId(), schema.listId, id);
  const row = (partial: Partial<Task> & Pick<Task, "id" | "title">): Task => ({
    notes: "",
    dueDate: null,
    dueSource: partial.dueDate ? "canonical" : "none",
    assigneeId: null,
    assigneeSource: partial.assigneeId ? "canonical" : "none",
    completed: false,
    priorityIds: [],
    statusIds: [],
    parentId: null,
    slackUrl: link(partial.id),
    ...partial,
  });
  return [
    row({
      id: "demo-overdue1",
      title: "Confirm Embassy load-in",
      notes: "Call Lena about the dock time.",
      dueDate: addDays(today, -2),
      assigneeId: ERIC,
      priorityIds: ["high"],
      statusIds: ["doing"],
    }),
    row({
      id: "demo-today001",
      title: "Send the Komets quote",
      dueDate: today,
      assigneeId: ERIC,
      priorityIds: ["normal"],
      statusIds: ["not_started"],
    }),
    row({
      id: "demo-week0001",
      title: "Order spare wireless packs",
      notes: "Need four packs for the weekend.",
      dueDate: addDays(today, 1),
      assigneeId: "U01JORDAN",
      priorityIds: ["normal"],
    }),
    row({
      id: "demo-later001",
      title: "Review the stage plot",
      dueDate: addDays(today, 12),
      assigneeId: "U01PRIYAS",
      priorityIds: ["low"],
      statusIds: ["waiting"],
    }),
    row({
      id: "demo-nodate01",
      title: "Capture ideas from the last show",
      notes: "Parking was tight on the north lot.",
    }),
    row({
      id: "demo-done0001",
      title: "Pay the truck invoice",
      dueDate: addDays(today, -1),
      assigneeId: ERIC,
      completed: true,
      priorityIds: ["high"],
    }),
    row({
      id: "demo-fallback",
      title: "Book the crew hotel",
      notes: "The to-do due date is empty, so this uses the other Due date column.",
      dueDate: addDays(today, -1),
      dueSource: "fallback",
      assigneeId: "U01JORDAN",
      assigneeSource: "fallback",
      priorityIds: ["high"],
    }),
    row({
      id: "demo-subtask1",
      title: "Confirm hotel parking",
      dueDate: today,
      assigneeId: ERIC,
      parentId: "demo-fallback",
    }),
  ];
}

async function demoTasks(today: string, schema: TaskSchema): Promise<Task[]> {
  const cached = await readCache<Task[]>(DEMO_KEY);
  if (cached && Array.isArray(cached) && cached.every((item) => item && typeof item.id === "string" && typeof item.title === "string")) {
    return cached;
  }
  const seeded = sampleTasks(today, schema);
  await writeCache(DEMO_KEY, seeded, 60 * 60 * 24 * 30);
  return seeded;
}

async function saveDemo(tasks: Task[]): Promise<void> {
  await store.set(DEMO_KEY, JSON.stringify(tasks));
}

function demoBoard(today: string, tasks: Task[]): TasksBoard {
  const schema = sampleSchema();
  return {
    today,
    demo: true,
    tasks,
    members: sampleMembers(),
    schema,
    error: null,
    warning: null,
    steps: [],
    canWrite: true,
    canAssign: true,
  };
}

function assertAssignee(patch: TaskPatch, people: Member[]): void {
  if (!patch.assigneeId) return;
  const person = people.find((member) => member.id === patch.assigneeId && member.active);
  if (!person) throw new UserFacingError("Choose a person from the Slack workspace.");
}

export async function loadBoard(today: string, options?: { fresh?: boolean }): Promise<TasksBoard> {
  if (demoMode()) {
    const schema = sampleSchema();
    return demoBoard(today, await demoTasks(today, schema));
  }
  return liveBoard(today, Boolean(options?.fresh));
}

async function reload(today: string): Promise<TasksBoard> {
  if (demoMode()) return loadBoard(today);
  await invalidateTaskCache();
  return liveBoard(today, true);
}

export async function createTask(today: string, input: NewTaskInput): Promise<TasksBoard> {
  if (demoMode()) {
    const schema = sampleSchema();
    const tasks = await demoTasks(today, schema);
    assertAssignee({ assigneeId: input.assigneeId }, sampleMembers());
    const id = `demo-${randomBytes(6).toString("hex")}`;
    const created: Task = {
      id,
      title: input.title,
      notes: input.notes,
      dueDate: input.dueDate,
      dueSource: input.dueDate ? "canonical" : "none",
      assigneeId: input.assigneeId,
      assigneeSource: input.assigneeId ? "canonical" : "none",
      completed: false,
      priorityIds: [],
      statusIds: [],
      parentId: null,
      slackUrl: slackRecordUrl(slackTeamId(), schema.listId, id),
    };
    await saveDemo([created, ...tasks]);
    return demoBoard(today, [created, ...tasks]);
  }
  const current = await liveBoard(today, true);
  if (current.error || !current.canWrite) throw new UserFacingError(current.error || "Slack is not ready to add tasks.", 503);
  assertAssignee({ assigneeId: input.assigneeId }, current.members);
  let fields: Record<string, unknown>[];
  try {
    fields = initialFields(current.schema, input);
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    throw new UserFacingError("That task could not be added.");
  }
  await slackCall("slackLists.items.create", {
    method: "POST",
    body: { list_id: current.schema.listId, initial_fields: fields },
  });
  return reload(today);
}

export async function updateTask(today: string, id: string, patch: TaskPatch): Promise<TasksBoard> {
  if (!isTaskId(id)) throw new UserFacingError("That task was not found.", 404);
  if (demoMode()) {
    if (!id.startsWith("demo-")) throw new UserFacingError("That task was not found.", 404);
    const schema = sampleSchema();
    const tasks = await demoTasks(today, schema);
    const index = tasks.findIndex((item) => item.id === id);
    if (index < 0) throw new UserFacingError("That task was not found.", 404);
    assertAssignee(patch, sampleMembers());
    const next = tasks.slice();
    next[index] = applyPatch(tasks[index], patch);
    await saveDemo(next);
    return demoBoard(today, next);
  }
  const current = await liveBoard(today, false);
  if (current.error || !current.canWrite) throw new UserFacingError(current.error || "Slack is not ready to edit tasks.", 503);
  if (!current.tasks.some((item) => item.id === id)) throw new UserFacingError("That task was not found.", 404);
  assertAssignee(patch, current.members);
  let cells: Record<string, unknown>[];
  try {
    cells = cellsForUpdate(id, current.schema, patch);
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    throw new UserFacingError("That change could not be saved.");
  }
  await slackCall("slackLists.items.update", {
    method: "POST",
    body: { list_id: current.schema.listId, cells },
  });
  return reload(today);
}
