import { errorResponse, json } from "../../../../../../lib/guard";
import { loadProductStock, requireAssetAdds } from "../../../../../../lib/warehouse/asset-adds";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAssetAdds();
    const { id } = await context.params;
    const stock = await loadProductStock(id);
    return json(stock);
  } catch (error) {
    return errorResponse(error);
  }
}
