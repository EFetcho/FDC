import assert from "node:assert/strict";
import { randomBytes } from "crypto";
import test from "node:test";
import { emptySchema, resolveSchema, type Task } from "./schema.ts";
import {
  applyImport,
  lookupImported,
  mapPriority,
  mapStatus,
  planImport,
  rowFromSlackTask,
  unmappedAssignees,
  type SlackImportRow,
} from "./import.ts";
import { importedTaskId, readNativeTask } from "./native.ts";

const ERIC = "U08L8K30V1A";

function row(partial: Partial<SlackImportRow> & Pick<SlackImportRow, "slackRecordId" | "title">): SlackImportRow {
  return {
    notes: "",
    dueDate: null,
    assigneeSlackId: null,
    completed: false,
    priorityLabel: null,
    statusLabel: null,
    listName: "Inbox",
    ...partial,
  };
}

test("Slack assignees map to dashboard emails, and unknown people are flagged", () => {
  const items = planImport([
    row({
      slackRecordId: "RecERIC0001",
      title: "Call Lena",
      dueDate: "2026-12-01",
      assigneeSlackId: ERIC,
      priorityLabel: "High",
      statusLabel: "In progress",
    }),
    row({
      slackRecordId: "RecNOMAP001",
      title: "Order packs",
      notes: "Need four",
      dueDate: "2026-12-20",
      assigneeSlackId: "U0UNKNOWN",
      priorityLabel: "Later",
      statusLabel: "Waiting",
      listName: "Shop",
    }),
    row({
      slackRecordId: "RecDONE0001",
      title: "Paid the invoice",
      assigneeSlackId: ERIC,
      completed: true,
      statusLabel: "In progress",
    }),
  ]);
  assert.equal(items[0]?.action, "create");
  assert.equal(items[0]?.assignee, "fetcho@fdcav.com");
  assert.equal(items[0]?.draft?.priority, "high");
  assert.equal(items[0]?.draft?.status, "in_progress");
  assert.equal(items[0]?.unmappedSlackId, null);
  assert.equal(items[1]?.assignee, null);
  assert.equal(items[1]?.unmappedSlackId, "U0UNKNOWN");
  assert.equal(items[1]?.draft?.priority, "normal");
  assert.equal(items[1]?.draft?.status, "waiting");
  assert.equal(items[1]?.warnings.some((warning) => warning.includes("U0UNKNOWN")), true);
  assert.equal(items[2]?.draft?.status, "done");
  assert.deepEqual(unmappedAssignees(items), [{ slackId: "U0UNKNOWN", count: 1 }]);
  assert.equal(mapPriority("Urgent").priority, "urgent");
  assert.equal(mapStatus("Not started", false).status, "todo");
  assert.equal(mapStatus("In progress", true).status, "done");
});

test("the same Slack record is skipped, unless it is still unassigned and untouched", () => {
  const original = row({ slackRecordId: "RecKEEP0001", title: "Keep me", assigneeSlackId: "U0UNKNOWN" });
  assert.equal(planImport([original])[0]?.action, "create");
  const saved = planImport([original], { existing: [{ slackRecordId: "RecKEEP0001", assignee: "fetcho@fdcav.com", version: 1 }] });
  assert.equal(saved[0]?.action, "skip");
  const filled = planImport([original], {
    existing: [{ slackRecordId: "RecKEEP0001", assignee: null, version: 1 }],
    mapping: { U0UNKNOWN: "nix@firstduecom.com" },
  });
  assert.equal(filled[0]?.action, "fill-assignee");
  assert.equal(filled[0]?.assignee, "nix@firstduecom.com");
  const edited = planImport([original], {
    existing: [{ slackRecordId: "RecKEEP0001", assignee: null, version: 2 }],
    mapping: { U0UNKNOWN: "nix@firstduecom.com" },
  });
  assert.equal(edited[0]?.action, "skip");
});

test("a Slack task row keeps the list labels", () => {
  const schema = resolveSchema(
    [
      { id: "ColTitle", name: "Name", type: "text", is_primary_column: true },
      { id: "ColPriority", name: "Priority", type: "select", options: { choices: [{ value: "high", label: "High" }] } },
      { id: "ColStatus", name: "Status", type: "select", options: { choices: [{ value: "doing", label: "In progress" }] } },
    ],
    "F0CKKC1R2DV",
    "Inbox",
  );
  const task: Task = {
    id: "RecLABEL001",
    title: "Send the quote",
    notes: "Komets",
    dueDate: "2026-12-11",
    dueSource: "canonical",
    assigneeId: ERIC,
    assigneeSource: "canonical",
    completed: false,
    priorityIds: ["high"],
    statusIds: ["doing"],
    parentId: null,
    slackUrl: "https://firstduecom.slack.com/lists/example",
  };
  const imported = rowFromSlackTask(task, schema);
  assert.equal(imported.priorityLabel, "High");
  assert.equal(imported.statusLabel, "In progress");
  assert.equal(imported.listName, "Inbox");
  assert.equal(rowFromSlackTask({ ...task, priorityIds: [], statusIds: [] }, emptySchema()).priorityLabel, null);
});

test("applying an import twice keeps one task and the Slack record id", async () => {
  const slackRecordId = `Rec${randomBytes(4).toString("hex").toUpperCase()}`;
  const source = row({
    slackRecordId,
    title: "Book the hotel",
    assigneeSlackId: ERIC,
    dueDate: "2026-12-18",
    priorityLabel: "Low",
  });
  const firstPlan = planImport([source]);
  const first = await applyImport(firstPlan, "fetcho@fdcav.com", new Date("2026-12-10T12:00:00.000Z"));
  assert.equal(first.created, 1);
  assert.equal(first.failed.length, 0);
  const existing = await lookupImported([source]);
  const second = await applyImport(planImport([source], { existing }), "fetcho@fdcav.com");
  assert.equal(second.created, 0);
  assert.equal(second.skipped, 1);
  const saved = await readNativeTask(importedTaskId(slackRecordId));
  assert.equal(saved?.slackRecordId, slackRecordId);
  assert.equal(saved?.assignee, "fetcho@fdcav.com");
  assert.equal(saved?.priority, "low");
  assert.equal(saved?.title, "Book the hotel");
});
