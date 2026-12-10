import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { UserFacingError } from "../../../../../lib/errors";
import { loadBoard } from "../../../../../lib/tasks/slack";
import {
  applyImport,
  lookupImported,
  planImport,
  rowFromSlackTask,
  unmappedAssignees,
  type SlackImportRow,
} from "../../../../../lib/tasks/import";
import { requireNativeTasksApi } from "../../../../../lib/tasks/native-guard";

export const dynamic = "force-dynamic";

const APPLY_CONFIRM = "import";

function readRows(value: unknown): SlackImportRow[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.slackRecordId !== "string") return [];
    return [
      {
        slackRecordId: row.slackRecordId,
        title: typeof row.title === "string" ? row.title : "",
        notes: typeof row.notes === "string" ? row.notes : "",
        dueDate: typeof row.dueDate === "string" ? row.dueDate : null,
        assigneeSlackId: typeof row.assigneeSlackId === "string" ? row.assigneeSlackId : null,
        completed: row.completed === true,
        priorityLabel: typeof row.priorityLabel === "string" ? row.priorityLabel : null,
        statusLabel: typeof row.statusLabel === "string" ? row.statusLabel : null,
        listName: typeof row.listName === "string" ? row.listName : "Inbox",
      },
    ];
  });
}

function readMap(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const next: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") next[key] = item;
  }
  return next;
}

export async function POST(request: Request) {
  try {
    const viewer = await requireNativeTasksApi();
    if (!viewer.owner) throw new UserFacingError("Only the owner can import tasks.", 403);
    const body = await readJson(request);
    const apply = body.apply === true;
    if (apply && body.confirm !== APPLY_CONFIRM) {
      throw new UserFacingError('Add confirm: "import" to apply. Leave it off to preview.');
    }
    let rows = readRows(body.rows);
    if (!rows && body.source === "slack") {
      const board = await loadBoard(viewer.today, { fresh: true });
      if (board.error) throw new UserFacingError(board.error, 503);
      rows = board.tasks.map((task) => rowFromSlackTask(task, board.schema));
    }
    if (!rows) throw new UserFacingError('Pass rows, or set source to "slack" to read the Inbox list.');
    const existing = await lookupImported(rows);
    const items = planImport(rows, { mapping: readMap(body.mapping) ?? undefined, existing });
    const summary = {
      dryRun: !apply,
      create: items.filter((item) => item.action === "create").length,
      fillAssignee: items.filter((item) => item.action === "fill-assignee").length,
      skip: items.filter((item) => item.action === "skip").length,
      invalid: items.filter((item) => item.action === "invalid").length,
      unmapped: unmappedAssignees(items),
      items: items.map((item) => ({
        slackRecordId: item.slackRecordId,
        action: item.action,
        title: item.title,
        assignee: item.assignee,
        unmappedSlackId: item.unmappedSlackId,
        warnings: item.warnings,
      })),
    };
    if (!apply) return json(summary);
    const applied = await applyImport(items, viewer.email);
    return json({ ...summary, dryRun: false, applied });
  } catch (error) {
    return errorResponse(error);
  }
}
