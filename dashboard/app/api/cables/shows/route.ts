import { requireCablesApi } from "../../../../lib/cable-package/guard";
import { listConfirmedShows } from "../../../../lib/cable-package/shows";
import { errorResponse, json } from "../../../../lib/guard";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireCablesApi();
    const result = await listConfirmedShows();
    return json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
