import { errorResponse, json, readJson } from "../../../../lib/guard";
import { createSerializedAsset, requireAssetAdds } from "../../../../lib/warehouse/asset-adds";
import { assetCreateInput } from "../../../../lib/warehouse/asset-fields";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const viewer = await requireAssetAdds();
    const body = await readJson(request);
    const result = await createSerializedAsset(assetCreateInput(body), viewer);
    return json({ ok: true, id: result.id, message: result.message, demo: result.demo });
  } catch (error) {
    return errorResponse(error);
  }
}
