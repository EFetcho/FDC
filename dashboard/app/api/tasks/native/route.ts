import { errorResponse, json, readJson } from "../../../../lib/guard";
import { canSeeTask } from "../../../../lib/tasks/model";
import { createNativeTask, loadNativeBoard, parseCreateBody, readAllLists } from "../../../../lib/tasks/native";
import { requireNativeTasksApi } from "../../../../lib/tasks/native-guard";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const viewer = await requireNativeTasksApi();
    return json(await loadNativeBoard(viewer, viewer.today));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const viewer = await requireNativeTasksApi();
    const input = parseCreateBody(await readJson(request), viewer.email);
    const task = await createNativeTask(input);
    const lists = await readAllLists();
    return json({ task, visible: canSeeTask(task, viewer, lists) });
  } catch (error) {
    return errorResponse(error);
  }
}
