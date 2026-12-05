import { errorResponse, json } from "../../../../lib/guard";
import { requireFinanceViewer } from "../../../../lib/finance/guard";
import { loadFinance } from "../../../../lib/finance/snapshot";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const viewer = await requireFinanceViewer();
    if (viewer === "none") return json({ error: "Sign in required." }, 401, PRIVATE);
    if (viewer === "deny") return json({ error: "Admin access is required." }, 403, PRIVATE);
    const loaded = await loadFinance();
    if (loaded.status === "error") return json({ error: loaded.message }, 500, PRIVATE);
    if (loaded.status === "empty") return json({ snapshot: null, sample: false }, 200, PRIVATE);
    return json({ snapshot: loaded.snapshot, sample: loaded.sample }, 200, PRIVATE);
  } catch (error) {
    return errorResponse(error);
  }
}
