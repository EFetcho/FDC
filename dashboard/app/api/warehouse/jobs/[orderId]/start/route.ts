import { errorResponse, json, readJson } from "../../../../../../lib/guard";
import { formatWhen } from "../../../../../../lib/time";
import { requireWarehouseApi } from "../../../../../../lib/warehouse/guard";
import { recordStart } from "../../../../../../lib/warehouse/starts";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ orderId: string }> }) {
  try {
    const viewer = await requireWarehouseApi();
    const { orderId } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) return json({ error: "That order was not found." }, 404);
    const body = await readJson(request);
    const kind = body.kind === "return" ? "return" : body.kind === "pull" ? "pull" : null;
    if (!kind) return json({ error: "Choose a pull or a return." }, 400);
    const start = await recordStart({ orderId, kind, email: viewer.email, name: viewer.name });
    const word = kind === "pull" ? "Pull" : "Return";
    return json({ ok: true, label: `${word} started by ${start.name} · ${formatWhen(new Date(start.at))}`, start });
  } catch (error) {
    return errorResponse(error);
  }
}
