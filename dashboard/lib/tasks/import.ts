import { UserFacingError } from "../errors";
import { isDateKey, optionLabel, type Task, type TaskSchema } from "./schema";
import { SLACK_ASSIGNEE_EMAILS } from "./assignee-map";
import {
  PRIORITIES,
  type Priority,
  type Status,
} from "./model";
import { createNativeTask, importedTaskId, readNativeTask, updateNativeTask } from "./native";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLACK_RECORD = /^[A-Za-z0-9_-]{4,80}$/;

export type SlackImportRow = {
  slackRecordId: string;
  title: string;
  notes: string;
  dueDate: string | null;
  assigneeSlackId: string | null;
  completed: boolean;
  priorityLabel: string | null;
  statusLabel: string | null;
  listName: string;
};

export type ImportDraft = {
  slackRecordId: string;
  title: string;
  notes: string;
  assignee: string | null;
  dueDate: string | null;
  priority: Priority;
  status: Status;
  list: string;
};

export type ImportAction = "create" | "skip" | "fill-assignee" | "invalid";

export type PlannedImport = {
  slackRecordId: string;
  action: ImportAction;
  title: string;
  assignee: string | null;
  unmappedSlackId: string | null;
  warnings: string[];
  draft: ImportDraft | null;
};

export type ExistingSlackTask = {
  slackRecordId: string;
  assignee: string | null;
  version: number;
};

export function normalizeAssigneeMap(mapping: Readonly<Record<string, string>>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [slackId, email] of Object.entries(mapping)) {
    const id = slackId.trim();
    const to = email.trim().toLowerCase();
    if (!id || !EMAIL.test(to)) continue;
    next[id] = to;
  }
  return next;
}

export function mergeAssigneeMap(
  base: Readonly<Record<string, string>> = SLACK_ASSIGNEE_EMAILS,
  overlay?: Readonly<Record<string, string>> | null,
): Record<string, string> {
  return { ...normalizeAssigneeMap(base), ...(overlay ? normalizeAssigneeMap(overlay) : {}) };
}

export function mapPriority(label: string | null): { priority: Priority; warning?: string } {
  if (!label?.trim()) return { priority: "normal" };
  const value = label.trim().toLowerCase();
  if (value === "low") return { priority: "low" };
  if (value === "normal" || value === "medium") return { priority: "normal" };
  if (value === "high") return { priority: "high" };
  if (value === "urgent" || value === "critical") return { priority: "urgent" };
  if (PRIORITIES.includes(value as Priority)) return { priority: value as Priority };
  return { priority: "normal", warning: `Priority "${label.trim()}" is not low, normal, high, or urgent. Saved as normal.` };
}

export function mapStatus(label: string | null, completed: boolean): { status: Status; warning?: string } {
  if (completed) return { status: "done" };
  if (!label?.trim()) return { status: "todo" };
  const value = label.trim().toLowerCase();
  if (value === "done" || value === "complete" || value === "completed") return { status: "done" };
  if (value === "in progress" || value === "in_progress" || value === "doing" || value === "started" || value === "working") {
    return { status: "in_progress" };
  }
  if (value === "waiting" || value === "blocked" || value === "on hold" || value === "hold") return { status: "waiting" };
  if (value === "to do" || value === "todo" || value === "not started" || value === "open" || value === "new") return { status: "todo" };
  return { status: "todo", warning: `Status "${label.trim()}" was saved as To do.` };
}

export function rowFromSlackTask(task: Task, schema: TaskSchema): SlackImportRow {
  const priorityId = task.priorityIds[0];
  const statusId = task.statusIds[0];
  return {
    slackRecordId: task.id,
    title: task.title,
    notes: task.notes,
    dueDate: task.dueDate,
    assigneeSlackId: task.assigneeId,
    completed: task.completed,
    priorityLabel: priorityId ? optionLabel(schema.priority, priorityId) : null,
    statusLabel: statusId ? optionLabel(schema.status, statusId) : null,
    listName: schema.listName || "Inbox",
  };
}

function cleanDue(value: string | null, warnings: string[]): string | null {
  if (!value) return null;
  if (isDateKey(value)) return value;
  warnings.push(`Due date "${value}" was skipped.`);
  return null;
}

export function planImport(
  rows: readonly SlackImportRow[],
  options: {
    mapping?: Readonly<Record<string, string>>;
    existing?: readonly ExistingSlackTask[];
    now?: Date;
  } = {},
): PlannedImport[] {
  const mapping = mergeAssigneeMap(SLACK_ASSIGNEE_EMAILS, options.mapping);
  const existing = new Map((options.existing ?? []).map((row) => [row.slackRecordId, row]));
  const seen = new Set<string>();
  return rows.map((row) => {
    const warnings: string[] = [];
    const slackRecordId = row.slackRecordId?.trim() ?? "";
    const title = row.title?.trim().replace(/\s+/g, " ") || "Untitled";
    if (!SLACK_RECORD.test(slackRecordId)) {
      return {
        slackRecordId: slackRecordId || "(missing)",
        action: "invalid" as const,
        title,
        assignee: null,
        unmappedSlackId: null,
        warnings: ["That Slack record id is not valid."],
        draft: null,
      };
    }
    if (seen.has(slackRecordId)) {
      return {
        slackRecordId,
        action: "skip" as const,
        title,
        assignee: null,
        unmappedSlackId: null,
        warnings: ["This Slack record is repeated in the same import."],
        draft: null,
      };
    }
    seen.add(slackRecordId);
    let assignee: string | null = null;
    let unmappedSlackId: string | null = null;
    const slackId = row.assigneeSlackId?.trim() || null;
    if (slackId) {
      const mapped = mapping[slackId];
      if (mapped) assignee = mapped;
      else {
        unmappedSlackId = slackId;
        warnings.push(`Slack user ${slackId} is not in the assignee map. Left unassigned.`);
      }
    }
    const priority = mapPriority(row.priorityLabel);
    const status = mapStatus(row.statusLabel, row.completed === true);
    if (priority.warning) warnings.push(priority.warning);
    if (status.warning) warnings.push(status.warning);
    const draft: ImportDraft = {
      slackRecordId,
      title: title.slice(0, 300),
      notes: (row.notes ?? "").replace(/\r\n/g, "\n").trim().slice(0, 8000),
      assignee,
      dueDate: cleanDue(row.dueDate, warnings),
      priority: priority.priority,
      status: status.status,
      list: row.listName?.trim().replace(/\s+/g, " ").slice(0, 80) || "Inbox",
    };
    const saved = existing.get(slackRecordId);
    if (!saved) {
      return { slackRecordId, action: "create", title: draft.title, assignee, unmappedSlackId, warnings, draft };
    }
    if (saved.version === 1 && !saved.assignee && assignee) {
      return {
        slackRecordId,
        action: "fill-assignee",
        title: draft.title,
        assignee,
        unmappedSlackId,
        warnings,
        draft,
      };
    }
    return {
      slackRecordId,
      action: "skip",
      title: draft.title,
      assignee: saved.assignee,
      unmappedSlackId: null,
      warnings: ["Already imported. Left as it is."],
      draft: null,
    };
  });
}

export function unmappedAssignees(items: readonly PlannedImport[]): { slackId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!item.unmappedSlackId) continue;
    counts.set(item.unmappedSlackId, (counts.get(item.unmappedSlackId) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([slackId, count]) => ({ slackId, count }))
    .sort((a, b) => b.count - a.count || a.slackId.localeCompare(b.slackId));
}

export async function lookupImported(rows: readonly { slackRecordId: string }[]): Promise<ExistingSlackTask[]> {
  const found: ExistingSlackTask[] = [];
  for (const row of rows) {
    const id = row.slackRecordId?.trim() ?? "";
    if (!SLACK_RECORD.test(id)) continue;
    const task = await readNativeTask(importedTaskId(id));
    if (!task) continue;
    found.push({ slackRecordId: id, assignee: task.assignee, version: task.version });
  }
  return found;
}

export type ImportApplyResult = {
  created: number;
  filled: number;
  skipped: number;
  invalid: number;
  failed: { slackRecordId: string; message: string }[];
};

export async function applyImport(items: readonly PlannedImport[], actor: string, now = new Date()): Promise<ImportApplyResult> {
  const result: ImportApplyResult = { created: 0, filled: 0, skipped: 0, invalid: 0, failed: [] };
  for (const item of items) {
    if (item.action === "skip") {
      result.skipped += 1;
      continue;
    }
    if (item.action === "invalid" || !item.draft) {
      result.invalid += 1;
      continue;
    }
    try {
      if (item.action === "fill-assignee") {
        await updateNativeTask(importedTaskId(item.draft.slackRecordId), actor, { assignee: item.draft.assignee }, now);
        result.filled += 1;
        continue;
      }
      await createNativeTask({
        actor,
        id: importedTaskId(item.draft.slackRecordId),
        title: item.draft.title,
        notes: item.draft.notes,
        assignee: item.draft.assignee,
        dueDate: item.draft.dueDate,
        priority: item.draft.priority,
        status: item.draft.status,
        list: item.draft.list,
        slackRecordId: item.draft.slackRecordId,
        now,
        source: "import",
      });
      result.created += 1;
    } catch (error) {
      if (error instanceof UserFacingError && error.status === 409) {
        result.skipped += 1;
        continue;
      }
      result.failed.push({
        slackRecordId: item.slackRecordId,
        message: error instanceof UserFacingError ? error.message : "That row could not be saved.",
      });
    }
  }
  return result;
}
