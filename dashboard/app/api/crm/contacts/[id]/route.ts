import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { mutateCrm } from "../../../../../lib/crm/db";
import { requireCrmApi } from "../../../../../lib/crm/guard";
import { contactPatchFromJson, updateContact } from "../../../../../lib/crm/mutate";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    await requireCrmApi();
    const patch = contactPatchFromJson(await readJson(request));
    const { db, result } = await mutateCrm((db) => updateContact(db, id, patch));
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
