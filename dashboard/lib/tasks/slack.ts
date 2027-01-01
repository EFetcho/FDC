import { randomBytes } from "crypto";
import { demoMode } from "../config";
import { UserFacingError } from "../errors";
import { store } from "../store";
import { addDays } from "../time";
import {
  AV_TO_DO_LIST_ID,
  AV_TO_DO_LIST_NAME,
  DEFAULT_LIST_ID,
  applyPatch,
  cellsForUpdate,
  emptySchema,
  initialFields,
  isListId,
  isSlackUserId,
  isTaskId,
  parseItem,
  preferredListId,
  resolveSchema,
  schemaFromListPayload,
  setupSteps,
  slackListId,
  slackRecordUrl,
  slackTeamId,
  type Member,
  type NewTaskInput,
  type RawItem,
  type SlackListChoice,
  type Task,
  type TaskPatch,
  type TaskSchema,
  type TasksBoard,
} from "./schema";

function taskCacheKey(listId: string): string {
  return `tasks:slack-list:v3:${listId}`;
}
const MEMBER_CACHE = "tasks:slack-members:v1";
const LIST_CACHE = "tasks:slack-lists:v1";
const DEMO_KEY = "tasks:demo:v1";
const TASK_TTL_SECONDS = 45;
const MEMBER_TTL_SECONDS = 10 * 60;
const LIST_TTL_SECONDS = 10 * 60;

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
    return new UserFacingError("The Slack app cannot open that list. Share the list with the app, then refresh.", 403);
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

const FALLBACK_LISTS: SlackListChoice[] = [
  { id: AV_TO_DO_LIST_ID, name: AV_TO_DO_LIST_NAME },
  { id: DEFAULT_LIST_ID, name: "Inbox" },
  { id: "F0CLV4Q0R32", name: "Client Requests" },
  { id: "F0CLWU355S4", name: "To Do" },
  { id: "F0CKKC1SZGF", name: "Team Setup Guide" },
  { id: "F0CL2KXPPMX", name: "Clients" },
  { id: "F0CL0HQEQKU", name: "Admin" },
  { id: "F0CLV4RQVPA", name: "Personal" },
];

function fallbackLists(): SlackListChoice[] {
  const lists = FALLBACK_LISTS.map((list) => ({ ...list }));
  const configured = slackListId();
  if (!lists.some((list) => list.id === configured)) lists.push({ id: configured, name: "Inbox" });
  return lists;
}

function blankBoard(today: string, listId: string, lists: SlackListChoice[], error: string | null, warning: string | null = null): TasksBoard {
  const name = lists.find((list) => list.id === listId)?.name ?? "Tasks";
  return {
    today,
    demo: false,
    tasks: [],
    members: [],
    lists,
    schema: { ...emptySchema(listId), listName: name },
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

export async function invalidateTaskCache(listId = slackListId()): Promise<void> {
  try {
    await store.del(taskCacheKey(listId));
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

type FilesPage = {
  ok: true;
  files?: Array<{ id?: string; title?: string; name?: string; filetype?: string }>;
  paging?: { pages?: number };
};

/** Lists this app can already open. files.list is preferred; the known workspace lists are the fallback. */
export async function listChoices(fresh = false): Promise<SlackListChoice[]> {
  if (demoMode() || !token()) return fallbackLists();
  if (!fresh) {
    const cached = await readCache<SlackListChoice[]>(LIST_CACHE);
    if (cached && Array.isArray(cached) && cached.every((list) => list && isListId(list.id) && typeof list.name === "string")) {
      return cached;
    }
  }
  try {
    const found: SlackListChoice[] = [];
    for (let page = 1; page <= 5; page += 1) {
      const data = await slackCall<FilesPage>("files.list", {
        method: "GET",
        query: { types: "lists", count: "100", page: String(page) },
      });
      for (const file of data.files ?? []) {
        const id = file.id?.trim() ?? "";
        if (!isListId(id) || found.some((list) => list.id === id)) continue;
        if (file.filetype && file.filetype !== "list") continue;
        const name = (file.title || file.name || "List").trim() || "List";
        found.push({ id, name });
      }
      const pages = data.paging?.pages ?? 1;
      if (page >= pages) break;
    }
    found.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id));
    const lists = found.length > 0 ? found : fallbackLists();
    if (found.length > 0) await writeCache(LIST_CACHE, lists, LIST_TTL_SECONDS);
    return lists;
  } catch (error) {
    console.error("Slack list catalog skipped", error instanceof Error ? error.message : error);
    return fallbackLists();
  }
}

function chooseList(lists: SlackListChoice[], requested?: string | null): string {
  if (requested && isListId(requested) && lists.some((list) => list.id === requested)) return requested;
  return preferredListId(lists);
}

async function fetchList(listId: string): Promise<{ schema: TaskSchema; tasks: Task[] }> {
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

function withAccess(
  board: Omit<TasksBoard, "canWrite" | "canAssign" | "members" | "warning" | "steps" | "lists"> & { warning?: string | null },
  people: Member[],
  lists: SlackListChoice[],
  warning: string | null,
): TasksBoard {
  const canAssign = Boolean(board.schema.assigneeColumnId || board.schema.assigneeFallbackColumnId || board.schema.assigneeTextColumnId) && people.some((person) => person.active);
  return {
    ...board,
    lists,
    members: people,
    warning,
    steps: warning ? setupSteps() : [],
    canWrite: true,
    canAssign: canAssign && !warning,
  };
}

async function liveBoard(today: string, fresh: boolean, listId: string, lists: SlackListChoice[]): Promise<TasksBoard> {
  if (!token()) {
    return blankBoard(today, listId, lists, "Slack is not connected yet. The list is still the source of truth once the bot can read it.");
  }
  try {
    let loaded = fresh ? null : await readCache<{ schema: TaskSchema; tasks: Task[] }>(taskCacheKey(listId));
    if (!loaded) {
      loaded = await fetchList(listId);
      await writeCache(taskCacheKey(listId), loaded, TASK_TTL_SECONDS);
    }
    let people: Member[] = [];
    let warning: string | null = null;
    try {
      people = await members(fresh);
    } catch (error) {
      warning = error instanceof UserFacingError ? error.message : "The people list could not be loaded.";
      console.error("Slack members failed", error instanceof Error ? error.message : error);
    }
    return withAccess({ today, demo: false, tasks: loaded.tasks, schema: loaded.schema, error: null }, people, lists, warning);
  } catch (error) {
    const message = error instanceof UserFacingError ? error.message : "That Slack list could not be loaded.";
    console.error("Slack list failed", error instanceof Error ? error.message : error);
    return blankBoard(today, listId, lists, message);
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

function demoKey(listId: string): string {
  return `${DEMO_KEY}:${listId}`;
}

function schemaFor(choice: SlackListChoice): TaskSchema {
  return { ...sampleSchema(), listId: choice.id, listName: choice.name };
}

async function demoTasks(today: string, schema: TaskSchema, listId: string): Promise<Task[]> {
  const cached = await readCache<Task[]>(demoKey(listId));
  if (cached && Array.isArray(cached) && cached.every((item) => item && typeof item.id === "string" && typeof item.title === "string")) {
    return cached;
  }
  const seeded = sampleTasks(today, schema);
  await writeCache(demoKey(listId), seeded, 60 * 60 * 24 * 30);
  return seeded;
}

async function saveDemo(listId: string, tasks: Task[]): Promise<void> {
  await store.set(demoKey(listId), JSON.stringify(tasks));
}

function demoBoard(today: string, tasks: Task[], schema: TaskSchema, lists: SlackListChoice[]): TasksBoard {
  return {
    today,
    demo: true,
    tasks,
    members: sampleMembers(),
    lists,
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

/** People column first. The text Assignee mention is separate so a rejected mention does not drop the person. */
async function saveCells(listId: string, schema: TaskSchema, cells: Record<string, unknown>[]): Promise<void> {
  const mentionId = schema.assigneeTextColumnId;
  const mention = mentionId ? cells.filter((cell) => cell.column_id === mentionId) : [];
  const rest = mentionId ? cells.filter((cell) => cell.column_id !== mentionId) : cells;
  if (rest.length > 0) {
    await slackCall("slackLists.items.update", {
      method: "POST",
      body: { list_id: listId, cells: rest },
    });
  }
  if (mention.length === 0) return;
  try {
    await slackCall("slackLists.items.update", {
      method: "POST",
      body: { list_id: listId, cells: mention },
    });
  } catch (error) {
    console.error("Assignee mention skipped", error instanceof Error ? error.message : error);
  }
}

export async function loadBoard(today: string, options?: { fresh?: boolean; listId?: string | null }): Promise<TasksBoard> {
  const lists = await listChoices(Boolean(options?.fresh));
  if (options?.listId && isListId(options.listId) && !lists.some((list) => list.id === options.listId)) {
    throw new UserFacingError("Choose a Slack list this app can open.");
  }
  const listId = chooseList(lists, options?.listId);
  const choice = lists.find((list) => list.id === listId) ?? { id: listId, name: "Tasks" };
  if (demoMode()) {
    const schema = schemaFor(choice);
    return demoBoard(today, await demoTasks(today, schema, listId), schema, lists);
  }
  return liveBoard(today, Boolean(options?.fresh), listId, lists);
}

async function reload(today: string, listId: string): Promise<TasksBoard> {
  if (demoMode()) return loadBoard(today, { listId });
  await invalidateTaskCache(listId);
  const lists = await listChoices(true);
  return liveBoard(today, true, listId, lists);
}

async function openList(today: string, requested: string | null): Promise<TasksBoard> {
  const lists = await listChoices();
  if (requested && isListId(requested) && !lists.some((list) => list.id === requested)) {
    throw new UserFacingError("Choose a Slack list this app can open.");
  }
  const listId = chooseList(lists, requested);
  if (demoMode()) return loadBoard(today, { listId });
  return liveBoard(today, true, listId, lists);
}

export async function createTask(today: string, input: NewTaskInput): Promise<TasksBoard> {
  const current = await openList(today, input.listId);
  if (demoMode()) {
    const tasks = current.tasks;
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
      slackUrl: slackRecordUrl(slackTeamId(), current.schema.listId, id),
    };
    await saveDemo(current.schema.listId, [created, ...tasks]);
    return demoBoard(today, [created, ...tasks], current.schema, current.lists);
  }
  if (current.error || !current.canWrite) throw new UserFacingError(current.error || "Slack is not ready to add tasks.", 503);
  assertAssignee({ assigneeId: input.assigneeId }, current.members);
  let fields: Record<string, unknown>[];
  try {
    fields = initialFields(current.schema, input);
  } catch (error) {
    if (error instanceof UserFacingError) throw error;
    throw new UserFacingError("That task could not be added.");
  }
  const created = await slackCall<{ item?: { id?: string } }>("slackLists.items.create", {
    method: "POST",
    body: { list_id: current.schema.listId, initial_fields: fields },
  });
  const itemId = created.item?.id;
  if (itemId && input.assigneeId) {
    await saveCells(current.schema.listId, current.schema, cellsForUpdate(itemId, current.schema, { assigneeId: input.assigneeId }));
  }
  return reload(today, current.schema.listId);
}

export async function updateTask(today: string, id: string, patch: TaskPatch, requestedListId?: string | null): Promise<TasksBoard> {
  if (!isTaskId(id)) throw new UserFacingError("That task was not found.", 404);
  const current = await openList(today, requestedListId ?? null);
  if (demoMode()) {
    if (!id.startsWith("demo-")) throw new UserFacingError("That task was not found.", 404);
    const tasks = current.tasks;
    const index = tasks.findIndex((item) => item.id === id);
    if (index < 0) throw new UserFacingError("That task was not found.", 404);
    assertAssignee(patch, sampleMembers());
    const next = tasks.slice();
    next[index] = applyPatch(tasks[index], patch);
    await saveDemo(current.schema.listId, next);
    return demoBoard(today, next, current.schema, current.lists);
  }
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
  await saveCells(current.schema.listId, current.schema, cells);
  return reload(today, current.schema.listId);
}
