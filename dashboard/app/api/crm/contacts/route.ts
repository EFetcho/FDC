import { errorResponse, json, readJson } from "../../../../lib/guard";
import { mutateCrm } from "../../../../lib/crm/db";
import { requireCrmApi } from "../../../../lib/crm/guard";
import { contactPatchFromJson, createContact } from "../../../../lib/crm/mutate";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireCrmApi();
    const body = contactPatchFromJson(await readJson(request));
    const { db, result } = await mutateCrm((db) => createContact(db, body));
    return json({
      contact: result,
      companies: db.companies,
      contacts: db.contacts,
      team: db.team,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
