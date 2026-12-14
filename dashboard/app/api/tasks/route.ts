import { errorResponse, json, readJson } from "../../../lib/guard";
import { parseNewTask } from "../../../lib/tasks/schema";
import { requireTasksApi } from "../../../lib/tasks/guard";
import { createTask, loadBoard } from "../../../lib/tasks/slack";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { today } = await requireTasksApi();
    const url = new URL(request.url);
    const fresh = url.searchParams.get("fresh") === "1";
    return json(await loadBoard(today, { fresh, listId: url.searchParams.get("list") }));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { today } = await requireTasksApi();
    const input = parseNewTask(await readJson(request));
    return json(await createTask(today, input));
  } catch (error) {
    return errorResponse(error);
  }
}
