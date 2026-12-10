import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { UserFacingError } from "../../../../../lib/errors";
import { shareTaskList } from "../../../../../lib/tasks/native";
import { requireNativeTasksApi } from "../../../../../lib/tasks/native-guard";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    const viewer = await requireNativeTasksApi();
    if (!viewer.owner) throw new UserFacingError("Only the owner can share a list.", 403);
    const body = await readJson(request);
    if (typeof body.name !== "string" || !body.name.trim()) throw new UserFacingError("Enter a list name.");
    if (!Array.isArray(body.members)) throw new UserFacingError("Add the email addresses who should see this list.");
    const members = body.members.filter((member): member is string => typeof member === "string");
    const list = await shareTaskList(body.name, members, viewer.email);
    return json({ list: { name: list.name, members: list.members } });
  } catch (error) {
    return errorResponse(error);
  }
}
