import { errorResponse, json, readJson } from "../../../../lib/guard";
import { createSerializedAsset, requireAssetAdds } from "../../../../lib/warehouse/asset-adds";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const viewer = await requireAssetAdds();
    const body = await readJson(request);
    const result = await createSerializedAsset({
      productId: typeof body.productId === "string" ? body.productId : "",
      epc: typeof body.epc === "string" ? body.epc : "",
      assetTag: typeof body.assetTag === "string" ? body.assetTag : "",
      purchaseDate: typeof body.purchaseDate === "string" ? body.purchaseDate : "",
      purchasePrice: typeof body.purchasePrice === "string" ? body.purchasePrice : "",
    }, viewer);
    return json({ ok: true, id: result.id, message: result.message, demo: result.demo });
  } catch (error) {
    return errorResponse(error);
  }
}
