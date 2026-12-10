import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { parsePatchBody, updateNativeTask, visibleTask } from "../../../../../lib/tasks/native";
import { requireNativeTasksApi } from "../../../../../lib/tasks/native-guard";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const viewer = await requireNativeTasksApi();
    const { id } = await context.params;
    await visibleTask(id, viewer);
    const task = await updateNativeTask(id, viewer.email, parsePatchBody(await readJson(request)));
    return json({ task });
  } catch (error) {
    return errorResponse(error);
  }
}
