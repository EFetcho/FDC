import { errorResponse, json, readJson } from "../../../../lib/guard";
import { requireTasksApi } from "../../../../lib/tasks/guard";
import { isTaskId, parseTaskPatch } from "../../../../lib/tasks/schema";
import { updateTask } from "../../../../lib/tasks/slack";
import { UserFacingError } from "../../../../lib/errors";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { today } = await requireTasksApi();
    const { id } = await context.params;
    if (!isTaskId(id)) throw new UserFacingError("That task was not found.", 404);
    const body = await readJson(request);
    const patch = parseTaskPatch(body);
    const listId = typeof body.listId === "string" ? body.listId : null;
    return json(await updateTask(today, id, patch, listId));
  } catch (error) {
    return errorResponse(error);
  }
}
