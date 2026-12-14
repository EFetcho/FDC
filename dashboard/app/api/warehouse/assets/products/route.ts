import { errorResponse, json } from "../../../../../lib/guard";
import { loadAssetProducts, requireAssetAdds } from "../../../../../lib/warehouse/asset-adds";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAssetAdds();
    const products = await loadAssetProducts();
    return json({ products });
  } catch (error) {
    return errorResponse(error);
  }
}
