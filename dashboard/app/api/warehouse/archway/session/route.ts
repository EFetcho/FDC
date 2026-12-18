import { errorResponse, json, readJson } from "../../../../../lib/guard";
import { loadJob } from "../../../../../lib/warehouse/jobs";
import {
  describeArchway,
  readArchwaySession,
  startArchwaySession,
  stopArchwaySession,
  type ArchwayKind,
  type ArchwaySession,
} from "../../../../../lib/warehouse/archway";
import { buildPullView, type PullView } from "../../../../../lib/warehouse/pull-sheet";
import { readSheet } from "../../../../../lib/warehouse/pull-store";
import { sheetLinesForGroups } from "../../../../../lib/warehouse/scan-catalog";
import { requireWarehouseApi } from "../../../../../lib/warehouse/guard";

export const dynamic = "force-dynamic";

function kindFrom(value: unknown): ArchwayKind | null {
  if (value === "return" || value === "pull") return value;
  return null;
}

function orderFrom(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function sheetView(orderId: string, kind: ArchwayKind): Promise<PullView | null> {
  const sheet = await readSheet(orderId, kind);
  if (!sheet) return null;
  const job = await loadJob(orderId);
  if (!job) return null;
  return buildPullView(sheet, await sheetLinesForGroups(job.groups));
}

export async function GET(request: Request) {
  try {
    await requireWarehouseApi();
    const url = new URL(request.url);
    const orderId = orderFrom(url.searchParams.get("orderId"));
    const kind = kindFrom(url.searchParams.get("kind"));
    const session = await readArchwaySession();
    return json({ ok: true, archway: describeArchway(session, orderId, kind) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const viewer = await requireWarehouseApi();
    const body = await readJson(request);
    const action = body.action === "start" || body.action === "stop" ? body.action : null;
    const kind = kindFrom(body.kind);
    const orderId = orderFrom(body.orderId);
    if (!action) return json({ error: "Start or stop the archway." }, 400);
    if (!kind) return json({ error: "Choose a pull or a return." }, 400);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) return json({ error: "That order was not found." }, 404);

    let session: ArchwaySession | null;
    let replaced: { orderId: string; kind: ArchwayKind } | null = null;
    if (action === "start") {
      const started = await startArchwaySession({ orderId, kind, actor: { email: viewer.email, name: viewer.name } });
      session = started.session;
      replaced = started.replaced;
    } else {
      session = (await stopArchwaySession({ orderId, kind })).session;
    }
    const view = await sheetView(orderId, kind);
    return json({
      ok: true,
      replaced,
      archway: describeArchway(session, orderId, kind),
      view,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
