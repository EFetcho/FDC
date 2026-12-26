import { errorResponse, json, readJson } from "../../../../../../lib/guard";
import { archwayView } from "../../../../../../lib/warehouse/archway";
import { requireWarehouseApi } from "../../../../../../lib/warehouse/guard";
import { loadJob } from "../../../../../../lib/warehouse/jobs";
import {
  applyOverride,
  approveAdd,
  buildPullView,
  finishSheet,
  openIssues,
  pauseSheet,
  resumeSheet,
  setAddResult,
  type PullSheet,
  type ScanEffect,
  type SheetActor,
} from "../../../../../../lib/warehouse/pull-sheet";
import { readSheet, saveSheet } from "../../../../../../lib/warehouse/pull-store";
import { sheetLinesForGroups } from "../../../../../../lib/warehouse/scan-catalog";
import { normalizeRead, splitReads } from "../../../../../../lib/warehouse/scan-queue";
import { scanOneCode } from "../../../../../../lib/warehouse/sheet-scan";
import { sendWarehouseAdd, warehouseAddsEnabled, warehouseForAdd } from "../../../../../../lib/warehouse/warehouse-adds";

export const dynamic = "force-dynamic";

function actorFrom(viewer: { email: string; name: string }): SheetActor {
  return { email: viewer.email, name: viewer.name, at: new Date().toISOString() };
}

export async function GET(request: Request, context: { params: Promise<{ orderId: string }> }) {
  try {
    await requireWarehouseApi();
    const { orderId } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) return json({ error: "That order was not found." }, 404);
    const kindParam = new URL(request.url).searchParams.get("kind");
    const kind = kindParam === "return" ? "return" : kindParam === "pull" ? "pull" : null;
    if (!kind) return json({ error: "Choose a pull or a return." }, 400);
    const job = await loadJob(orderId);
    if (!job) return json({ error: "That order was not found." }, 404);
    const sheet = await readSheet(orderId, kind);
    if (!sheet) return json({ error: "Open the sheet before scanning." }, 409);
    const lines = await sheetLinesForGroups(job.groups);
    return json({ ok: true, ...(await archwayView(orderId, kind, sheet, lines)) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ orderId: string }> }) {
  try {
    const viewer = await requireWarehouseApi();
    const { orderId } = await context.params;
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) return json({ error: "That order was not found." }, 404);
    const body = await readJson(request);
    const kind = body.kind === "return" ? "return" : body.kind === "pull" ? "pull" : null;
    if (!kind) return json({ error: "Choose a pull or a return." }, 400);
    const job = await loadJob(orderId);
    if (!job) return json({ error: "That order was not found." }, 404);
    const lines = await sheetLinesForGroups(job.groups);
    const actor = actorFrom(viewer);
    const existing = await readSheet(orderId, kind);
    if (!existing) return json({ error: "Open the sheet before scanning." }, 409);
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "scan") {
      if (existing.status !== "active") return json({ error: "Resume the sheet before scanning." }, 409);
      const pieces = splitReads(String(body.code ?? "")).map((piece) => normalizeRead(piece)).filter(Boolean);
      if (pieces.length === 0) return json({ error: "Scan a barcode or an RFID tag." }, 400);
      let current = existing;
      let effect: ScanEffect = "error";
      let message = "That scan could not be read.";
      for (const code of pieces) {
        const scanned = await scanOneCode(current, lines, actor, code);
        if (scanned.transient) {
          if (current !== existing) await saveSheet(current);
          return json({
            ok: false,
            transient: true,
            message: scanned.message,
            view: buildPullView(current, lines),
          }, 429);
        }
        current = scanned.sheet;
        effect = scanned.effect;
        message = scanned.message;
      }
      await saveSheet(current);
      return json({ ok: true, effect, message, view: buildPullView(current, lines) });
    }

    if (action === "approve") {
      if (existing.status !== "active") return json({ error: "Resume the sheet before adding." }, 409);
      const scanId = typeof body.scanId === "string" ? body.scanId : "";
      const approved = approveAdd(existing, scanId, actor);
      if (!approved.ok) return json({ error: approved.message }, 400);
      let next: PullSheet = approved.sheet;
      const warehouseId = warehouseForAdd(lines.map((line) => line.warehouse));
      if (!approved.add.productId) {
        next = setAddResult(next, approved.add.id, {
          status: "failed",
          message: "This item has no Lasso product id, so it was not sent.",
        });
      } else if (warehouseAddsEnabled()) {
        const sent = await sendWarehouseAdd({
          orderId,
          productId: approved.add.productId,
          warehouseId,
        });
        next = setAddResult(next, approved.add.id, {
          status: sent.sent ? "sent" : sent.failed ? "failed" : "pending",
          message: sent.message,
          lineId: sent.lineId,
        });
      }
      await saveSheet(next);
      return json({ ok: true, view: buildPullView(next, lines) });
    }

    if (action === "pause") {
      const paused = pauseSheet(existing, actor.at);
      await saveSheet(paused);
      return json({ ok: true, view: buildPullView(paused, lines) });
    }

    if (action === "resume") {
      if (existing.status === "complete") return json({ error: "This sheet is already complete." }, 409);
      const resumed = resumeSheet(existing);
      await saveSheet(resumed);
      return json({ ok: true, view: buildPullView(resumed, lines) });
    }

    if (action === "override") {
      if (existing.status !== "active") return json({ error: "Resume the sheet before overriding." }, 409);
      const issueKey = typeof body.issueKey === "string" ? body.issueKey : "";
      const note = typeof body.note === "string" ? body.note : "";
      if (!openIssues(existing, lines).some((issue) => issue.key === issueKey)) {
        return json({ error: "That item is already resolved." }, 400);
      }
      const next = applyOverride(existing, issueKey, note, actor);
      await saveSheet(next);
      return json({ ok: true, view: buildPullView(next, lines) });
    }

    if (action === "complete") {
      const finished = finishSheet(existing, lines, actor);
      if (!finished.ok) return json({ error: finished.message, view: buildPullView(existing, lines) }, 409);
      await saveSheet(finished.sheet);
      return json({ ok: true, view: buildPullView(finished.sheet, lines) });
    }

    return json({ error: "That action is not on the pull sheet." }, 400);
  } catch (error) {
    return errorResponse(error);
  }
}
