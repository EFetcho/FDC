import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPatch,
  cellsForUpdate,
  filterTasks,
  formatMentions,
  initialFields,
  parseItem,
  parseNewTask,
  parseTaskPatch,
  plainFromField,
  preferredListId,
  resolveSchema,
  restoreMentions,
  schemaFromListPayload,
  signedInPath,
  signedOutPath,
  sortTasks,
  taskGroup,
  weekEndSunday,
  type RawItem,
  type Task,
  type TaskSchema,
} from "./schema.ts";

const today = "2026-12-05";

const inboxColumns = [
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
    options: { choices: [{ value: "high", label: "High" }, { value: "low", label: "Low" }] },
  },
  { id: "ColNotes", name: "Notes", key: "notes", type: "rich_text" },
];

function schema(): TaskSchema {
  return resolveSchema(inboxColumns, "F0CKKC1R2DV", "Inbox");
}

function task(partial: Partial<Task> = {}): Task {
  return {
    id: "RecTASK0001",
    title: "Call the venue",
    notes: "",
    dueDate: null,
    dueSource: "none",
    assigneeId: null,
    assigneeSource: "none",
    completed: false,
    priorityIds: [],
    statusIds: [],
    parentId: null,
    slackUrl: "https://firstduecom.slack.com/lists/T08L8K3088L/F0CKKC1R2DV?record_id=RecTASK0001",
    ...partial,
  };
}

test("built-in to-do columns win over the duplicate date and assignee columns", () => {
  const resolved = schema();
  assert.equal(resolved.titleColumnId, "ColTitle");
  assert.equal(resolved.dueColumnId, "ColTodoDue");
  assert.equal(resolved.dueFallbackColumnId, "ColDue");
  assert.equal(resolved.assigneeColumnId, "ColTodoWho");
  assert.equal(resolved.assigneeFallbackColumnId, "ColPeople");
  assert.equal(resolved.completedColumnId, "ColDone");
  assert.equal(resolved.doneCheckboxColumnId, null);
  assert.equal(resolved.notesColumnId, "ColNotes");
  assert.equal(resolved.priority?.options[0]?.label, "High");
  assert.equal(resolved.assigneeNotifies, false);
});

test("older built-in type names still count as the canonical to-do columns", () => {
  const resolved = resolveSchema(
    [
      { id: "ColTitle", name: "Title", type: "text", is_primary_column: true },
      { id: "ColDue", name: "Due date", type: "date" },
      { id: "ColBuiltInDue", name: "Due Date", type: "due_date" },
      { id: "ColPeople", name: "Owner", type: "user" },
      { id: "ColBuiltInWho", name: "Assignee", type: "assignee", options: { notify_users: true } },
      { id: "ColBuiltInDone", name: "Completed", type: "completed" },
      { id: "ColNotes", name: "Details", type: "text" },
    ],
    "F0CKKC1R2DV",
    "Inbox",
  );
  assert.equal(resolved.dueColumnId, "ColBuiltInDue");
  assert.equal(resolved.dueFallbackColumnId, "ColDue");
  assert.equal(resolved.assigneeColumnId, "ColBuiltInWho");
  assert.equal(resolved.assigneeFallbackColumnId, "ColPeople");
  assert.equal(resolved.completedColumnId, "ColBuiltInDone");
  assert.equal(resolved.doneCheckboxColumnId, null);
  assert.equal(resolved.notesColumnId, "ColNotes");
  assert.equal(resolved.assigneeNotifies, true);
});

test("an empty canonical due date falls back to the other date column", () => {
  const item: RawItem = {
    id: "RecTASK0001",
    fields: [
      { column_id: "ColTitle", text: "Book the hotel" },
      { column_id: "ColDue", date: ["2026-12-04"] },
      { column_id: "ColPeople", user: ["U08L8K30V1A"] },
    ],
  };
  const parsed = parseItem(item, schema(), "T08L8K3088L");
  assert.ok(parsed);
  assert.equal(parsed?.dueDate, "2026-12-04");
  assert.equal(parsed?.dueSource, "fallback");
  assert.equal(parsed?.assigneeId, "U08L8K30V1A");
  assert.equal(parsed?.assigneeSource, "fallback");
});

test("a canonical value is kept when the duplicate column also has a value", () => {
  const item: RawItem = {
    id: "RecTASK0002",
    fields: [
      {
        column_id: "ColTitle",
        rich_text: [{ type: "rich_text", elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Send the quote" }] }] }],
      },
      { column_id: "ColTodoDue", date: ["2026-12-06"] },
      { column_id: "ColDue", date: ["2026-11-01"] },
      { column_id: "ColTodoWho", user: ["U01JORDAN"] },
      { column_id: "ColPeople", user: ["U08L8K30V1A"] },
      { column_id: "ColDone", checkbox: true },
      { column_id: "ColNotes", text: "Bring the plot." },
      { column_id: "ColPriority", select: ["high"] },
    ],
  };
  const parsed = parseItem(item, schema(), "T08L8K3088L");
  assert.equal(parsed?.title, "Send the quote");
  assert.equal(parsed?.dueDate, "2026-12-06");
  assert.equal(parsed?.dueSource, "canonical");
  assert.equal(parsed?.assigneeId, "U01JORDAN");
  assert.equal(parsed?.assigneeSource, "canonical");
  assert.equal(parsed?.completed, true);
  assert.equal(parsed?.notes, "Bring the plot.");
  assert.deepEqual(parsed?.priorityIds, ["high"]);
});

test("saturday groups the rest of the week through sunday", () => {
  assert.equal(weekEndSunday(today), "2026-12-06");
  assert.equal(taskGroup("2026-12-04", today), "overdue");
  assert.equal(taskGroup(today, today), "today");
  assert.equal(taskGroup("2026-12-06", today), "week");
  assert.equal(taskGroup("2026-12-07", today), "later");
  assert.equal(taskGroup(null, today), "none");
  assert.equal(taskGroup("2026-12-05", "2026-12-06"), "overdue");
  assert.equal(weekEndSunday("2026-12-06"), "2026-12-06");
});

test("filters hide completed work until asked, and search assignee and priority", () => {
  const rows = [
    task({ id: "RecOPEN0001", title: "Embassy load-in", assigneeId: "U08L8K30V1A", dueDate: "2026-12-04", priorityIds: ["high"] }),
    task({ id: "RecDONE0001", title: "Pay the truck", completed: true, dueDate: "2026-12-01", notes: "invoice 440" }),
    task({ id: "RecOPEN0002", title: "Order packs", assigneeId: "U01JORDAN", dueDate: "2026-12-06" }),
  ];
  const names = (id: string | null) => (id === "U08L8K30V1A" ? "Eric Fetcho" : id === "U01JORDAN" ? "Jordan Hale" : "Unassigned");
  const open = filterTasks(rows, { text: "", assignee: "all", priority: "all", status: "all", completion: "open" }, names);
  assert.deepEqual(open.map((item) => item.id), ["RecOPEN0001", "RecOPEN0002"]);
  const done = filterTasks(rows, { text: "invoice", assignee: "all", priority: "all", status: "all", completion: "any" }, names);
  assert.deepEqual(done.map((item) => item.id), ["RecDONE0001"]);
  const eric = filterTasks(rows, { text: "eric", assignee: "all", priority: "all", status: "all", completion: "open" }, names);
  assert.deepEqual(eric.map((item) => item.id), ["RecOPEN0001"]);
  const high = filterTasks(rows, { text: "", assignee: "U08L8K30V1A", priority: "high", status: "all", completion: "open" }, names);
  assert.deepEqual(high.map((item) => item.id), ["RecOPEN0001"]);
  const unassigned = filterTasks(
    [task({ assigneeId: null }), task({ id: "RecOPEN0009", assigneeId: "U08L8K30V1A" })],
    { text: "", assignee: "unassigned", priority: "all", status: "all", completion: "open" },
    names,
  );
  assert.equal(unassigned.length, 1);
  const mentioned = filterTasks(
    [task({ id: "RecMENT0001", title: "Ask <@U08L8K30V1A> about power" })],
    { text: "eric", assignee: "all", priority: "all", status: "all", completion: "open" },
    names,
    (id) => (id === "U08L8K30V1A" ? "Eric Fetcho" : null),
  );
  assert.deepEqual(mentioned.map((item) => item.id), ["RecMENT0001"]);
});

test("sorting puts finished items after open ones and overdue dates oldest first", () => {
  const rows = sortTasks(
    [
      task({ id: "RecLATER01", title: "B", dueDate: "2026-12-04", completed: true }),
      task({ id: "RecFIRST1", title: "A", dueDate: "2026-12-01" }),
      task({ id: "RecTHIRD1", title: "C", dueDate: "2026-12-03" }),
    ],
    "overdue",
  );
  assert.deepEqual(rows.map((item) => item.id), ["RecFIRST1", "RecTHIRD1", "RecLATER01"]);
});

test("updates write the canonical columns and can clear a date or assignee", () => {
  const resolved = schema();
  const cells = cellsForUpdate("RecTASK0001", resolved, {
    title: "New title",
    dueDate: "2026-12-08",
    assigneeId: "U08L8K30V1A",
    completed: true,
    notes: "Dock at 8",
  });
  assert.deepEqual(
    cells.map((cell) => cell.column_id),
    ["ColTitle", "ColNotes", "ColTodoDue", "ColDue", "ColTodoWho", "ColDone"],
  );
  const due = cells.find((cell) => cell.column_id === "ColTodoDue");
  const otherDue = cells.find((cell) => cell.column_id === "ColDue");
  assert.deepEqual(due?.date, ["2026-12-08"]);
  assert.deepEqual(otherDue?.date, ["2026-12-08"]);
  const cleared = cellsForUpdate("RecTASK0001", resolved, { dueDate: null, assigneeId: null });
  assert.deepEqual(cleared.find((cell) => cell.column_id === "ColTodoDue")?.date, []);
  assert.deepEqual(cleared.find((cell) => cell.column_id === "ColDue")?.date, []);
  assert.deepEqual(cleared.find((cell) => cell.column_id === "ColTodoWho")?.user, []);
});

test("a missing built-in due column still writes the other due date", () => {
  const resolved = schema();
  resolved.dueColumnId = null;
  const cells = cellsForUpdate("RecTASK0001", resolved, { dueDate: "2026-12-09" });
  assert.equal(cells[0]?.column_id, "ColDue");
  assert.deepEqual(cells[0]?.date, ["2026-12-09"]);
});

test("Due Date and Due date both receive the same value", () => {
  const resolved = resolveSchema(
    [
      { id: "ColTitle", name: "Name", type: "text", is_primary_column: true },
      { id: "ColCustomDue", name: "Due date", type: "date" },
      { id: "ColBuiltInDue", name: "Due Date", type: "due_date" },
    ],
    "F0CKKC1R2DV",
    "Inbox",
  );
  assert.equal(resolved.dueColumnId, "ColBuiltInDue");
  assert.equal(resolved.dueFallbackColumnId, "ColCustomDue");
  const written = cellsForUpdate("RecTASK0001", resolved, { dueDate: "2026-12-09" });
  assert.deepEqual(
    written.map((cell) => cell.column_id),
    ["ColBuiltInDue", "ColCustomDue"],
  );
  assert.deepEqual(written[0]?.date, ["2026-12-09"]);
  assert.deepEqual(written[1]?.date, ["2026-12-09"]);
  const cleared = cellsForUpdate("RecTASK0001", resolved, { dueDate: null });
  assert.deepEqual(cleared[0]?.date, []);
  assert.deepEqual(cleared[1]?.date, []);
});

test("a Done checkbox is stored beside the built-in Completed column and either check counts", () => {
  const resolved = resolveSchema(
    [
      { id: "ColTitle", name: "Name", type: "text", is_primary_column: true },
      { id: "ColDoneBox", name: "Done", key: "done", type: "checkbox" },
      { id: "ColBuiltIn", name: "Completed", key: "todo_completed", type: "todo_completed" },
    ],
    "F0CKUGF90HZ",
    "AV To Do",
  );
  assert.equal(resolved.completedColumnId, "ColBuiltIn");
  assert.equal(resolved.doneCheckboxColumnId, "ColDoneBox");
  const open = parseItem({ id: "RecTASK0008", fields: [] }, resolved, "T08L8K3088L");
  const fromBuiltin = parseItem(
    { id: "RecTASK0008", fields: [{ column_id: "ColBuiltIn", checkbox: true }] },
    resolved,
    "T08L8K3088L",
  );
  const fromBox = parseItem(
    { id: "RecTASK0008", fields: [{ column_id: "ColDoneBox", checkbox: [true] }] },
    resolved,
    "T08L8K3088L",
  );
  assert.equal(open?.completed, false);
  assert.equal(fromBuiltin?.completed, true);
  assert.equal(fromBox?.completed, true);
  const written = cellsForUpdate("RecTASK0008", resolved, { completed: false });
  assert.deepEqual(
    written.map((cell) => [cell.column_id, cell.checkbox]),
    [
      ["ColBuiltIn", false],
      ["ColDoneBox", false],
    ],
  );
});

test("Team Setup Guide keeps its lone Done checkbox", () => {
  const resolved = resolveSchema(
    [
      { id: "ColTitle", name: "Task", type: "text", is_primary_column: true },
      { id: "ColGuideDone", name: "Done", key: "done", type: "checkbox" },
      { id: "ColReady", name: "Ready", type: "checkbox" },
    ],
    "F0CKKC1SZGF",
    "Team Setup Guide",
  );
  assert.equal(resolved.completedColumnId, "ColGuideDone");
  assert.equal(resolved.doneCheckboxColumnId, null);
  assert.equal(resolved.dueColumnId, null);
  const parsed = parseItem(
    { id: "RecGUIDE001", fields: [{ column_id: "ColGuideDone", checkbox: true }] },
    resolved,
    "T08L8K3088L",
  );
  assert.equal(parsed?.completed, true);
  const cells = cellsForUpdate("RecGUIDE001", resolved, { completed: true });
  assert.deepEqual(cells, [{ row_id: "RecGUIDE001", column_id: "ColGuideDone", checkbox: true }]);
});

test("new tasks send the assignee to the people column and the text assignee column", () => {
  const resolved = resolveSchema(
    [
      ...inboxColumns,
      { id: "ColAssignText", name: "Assignee", key: "assignee_text", type: "text" },
    ],
    "F0CKUGF90HZ",
    "AV To Do",
  );
  assert.equal(resolved.assigneeColumnId, "ColTodoWho");
  assert.equal(resolved.assigneeTextColumnId, "ColAssignText");
  const fields = initialFields(resolved, {
    title: "Stamp cards",
    notes: "",
    dueDate: null,
    assigneeId: "U0CN0ULUC3G",
    listId: "F0CKUGF90HZ",
  });
  const people = fields.find((field) => field.column_id === "ColTodoWho");
  assert.deepEqual(people?.user, ["U0CN0ULUC3G"]);
  assert.equal(fields.some((field) => field.column_id === "ColAssignText"), false);
  const written = cellsForUpdate("RecTASK0003", resolved, { assigneeId: "U0CN0ULUC3G" });
  const text = written.find((field) => field.column_id === "ColAssignText");
  assert.deepEqual(text?.rich_text, [
    {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [{ type: "user", user_id: "U0CN0ULUC3G" }],
        },
      ],
    },
  ]);
  const cleared = cellsForUpdate("RecTASK0003", resolved, { assigneeId: null });
  const clearedText = cleared.find((field) => field.column_id === "ColAssignText");
  assert.deepEqual(clearedText?.rich_text, [
    { type: "rich_text", elements: [{ type: "rich_text_section", elements: [] }] },
  ]);
  const mentioned = parseItem(
    {
      id: "RecTASK0003",
      fields: [
        {
          column_id: "ColAssignText",
          rich_text: [
            {
              type: "rich_text",
              elements: [{ type: "rich_text_section", elements: [{ type: "user", user_id: "U0CN0ULUC3G" }] }],
            },
          ],
        },
      ],
    },
    resolved,
    "T08L8K3088L",
  );
  assert.equal(mentioned?.assigneeId, "U0CN0ULUC3G");
  assert.equal(mentioned?.assigneeSource, "fallback");
});

test("the add-task list defaults to AV To Do", () => {
  assert.equal(
    preferredListId([
      { id: "F0CKKC1R2DV", name: "Inbox" },
      { id: "F0CKUGF90HZ", name: "AV To Do" },
    ]),
    "F0CKUGF90HZ",
  );
  assert.equal(preferredListId([{ id: "F0CLWU355S4", name: "To Do" }]), "F0CLWU355S4");
});

test("new tasks send only the fields that were filled in", () => {
  const fields = initialFields(schema(), {
    title: "Call Lena",
    notes: "",
    dueDate: "2026-12-06",
    assigneeId: null,
    listId: null,
  });
  assert.equal(fields.length, 3);
  assert.equal(fields[0]?.column_id, "ColTitle");
  assert.equal(fields[1]?.column_id, "ColTodoDue");
  assert.equal(fields[2]?.column_id, "ColDue");
  assert.deepEqual(fields[1]?.date, ["2026-12-06"]);
  assert.deepEqual(fields[2]?.date, ["2026-12-06"]);
  assert.equal("row_id" in fields[0]!, false);
});

test("list payload schema is read from list metadata", () => {
  const extracted = schemaFromListPayload({ list: { title: "Inbox", list_metadata: { schema: inboxColumns } } });
  assert.equal(extracted.name, "Inbox");
  assert.equal(resolveSchema(extracted.schema, "F0CKKC1R2DV", extracted.name).dueColumnId, "ColTodoDue");
});

test("rich text user mentions stay in titles and notes without replacing the assignee", () => {
  const nameFor = (id: string) => (id === "U08L8K30V1A" ? "Eric Fetcho" : id === "U01JORDAN" ? "Jo" : null);
  const title = plainFromField({
    rich_text: [
      {
        type: "rich_text",
        elements: [
          {
            type: "rich_text_section",
            elements: [
              { type: "text", text: "Ask " },
              { type: "user", user_id: "U08L8K30V1A" },
              { type: "text", text: " and " },
              { type: "user", user_id: "U0NOBODY1" },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(title, "Ask <@U08L8K30V1A> and <@U0NOBODY1>");
  assert.equal(formatMentions(title, nameFor), "Ask @Eric Fetcho and @U0NOBODY1");
  assert.equal(restoreMentions(formatMentions(title, nameFor), title, nameFor), title);
  assert.equal(restoreMentions("Ask @Eric Fetcho Monday and @U0NOBODY1", title, nameFor), "Ask <@U08L8K30V1A> Monday and <@U0NOBODY1>");
  assert.equal(restoreMentions("Ask @Jordan", "Ask <@U01JORDAN>", nameFor), "Ask @Jordan");
  const resolved = resolveSchema(
    [
      { id: "ColTitle", name: "Name", type: "text", is_primary_column: true },
      { id: "ColAssignText", name: "Assignee", type: "rich_text" },
      { id: "ColNotes", name: "Notes", type: "rich_text" },
    ],
    "F0CKUGF90HZ",
    "AV To Do",
  );
  const parsed = parseItem(
    {
      id: "RecTASK0004",
      fields: [
        {
          column_id: "ColTitle",
          rich_text: [
            {
              type: "rich_text",
              elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Ask " }, { type: "user", user_id: "U08L8K30V1A" }] }],
            },
          ],
        },
        {
          column_id: "ColNotes",
          rich_text: [
            {
              type: "rich_text",
              elements: [{ type: "rich_text_section", elements: [{ type: "user", user_id: "U01JORDAN" }, { type: "text", text: " owns this" }] }],
            },
          ],
        },
        {
          column_id: "ColAssignText",
          rich_text: [
            {
              type: "rich_text",
              elements: [{ type: "rich_text_section", elements: [{ type: "user", user_id: "U0CN0ULUC3G" }] }],
            },
          ],
        },
      ],
    },
    resolved,
    "T08L8K3088L",
  );
  assert.equal(parsed?.title, "Ask <@U08L8K30V1A>");
  assert.equal(parsed?.notes, "<@U01JORDAN> owns this");
  assert.equal(parsed?.assigneeId, "U0CN0ULUC3G");
  assert.equal(parsed?.assigneeSource, "fallback");
});

test("sign-in returns to tasks only for that path", () => {
  assert.equal(signedInPath("/tasks"), "/tasks");
  assert.equal(signedInPath("/crm"), "/crm");
  assert.equal(signedInPath("https://example.com"), "/crm");
  assert.equal(signedInPath(null), "/crm");
  assert.equal(signedOutPath("/tasks"), "/tasks/login");
  assert.equal(signedOutPath(undefined), "/crm/login");
});

test("task input rejects a bad date and keeps a blank note off the create", () => {
  assert.throws(() => parseTaskPatch({ dueDate: "2026-02-31" }), /real date/);
  const created = parseNewTask({ title: "  Order batteries  ", notes: "", dueDate: "", assigneeId: "" });
  assert.deepEqual(created, { title: "Order batteries", notes: "", dueDate: null, assigneeId: null, listId: null });
  const placed = parseNewTask({ title: "Label cases", listId: "F0CKUGF90HZ", assigneeId: "U08L8K30V1A" });
  assert.equal(placed.listId, "F0CKUGF90HZ");
  assert.equal(placed.assigneeId, "U08L8K30V1A");
  const edited = applyPatch(task({ dueSource: "fallback", dueDate: "2026-12-01" }), { dueDate: "2026-12-10" });
  assert.equal(edited.dueDate, "2026-12-10");
  assert.equal(edited.dueSource, "canonical");
});
