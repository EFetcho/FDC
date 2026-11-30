import { errorResponse, readJson } from "../../../../lib/guard";
import { UserFacingError } from "../../../../lib/errors";
import { mutateCrm } from "../../../../lib/crm/db";
import { requireCrmApi } from "../../../../lib/crm/guard";
import { saveTeam } from "../../../../lib/crm/mutate";
import { publish } from "../../../../lib/crm/publish";
import type { TeamMember } from "../../../../lib/crm/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { session, today } = await requireCrmApi(true);
    const body = await readJson(request);
    if (!Array.isArray(body.team)) throw new UserFacingError("The team update was not valid.");
    const team = body.team as TeamMember[];
    const { db } = await mutateCrm((db) => {
      saveTeam(db, team, session.email);
    });
    return publish(db, today);
  } catch (error) {
    return errorResponse(error);
  }
}
