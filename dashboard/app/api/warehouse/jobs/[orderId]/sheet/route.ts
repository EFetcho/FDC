import { errorResponse, json, readJson } from "../../../../../../lib/guard";
import { UserFacingError, friendlyError } from "../../../../../../lib/errors";
import { requireWarehouseApi } from "../../../../../../lib/warehouse/guard";
import { loadJob } from "../../../../../../lib/warehouse/jobs";
import {
  applyOverride,
  applyScan,
  approveAdd,
  buildPullView,
  finishSheet,
  openIssues,
  pauseSheet,
  resumeSheet,
  setAddResult,
  type PullSheet,
  type SheetActor,
} from "../../../../../../lib/warehouse/pull-sheet";
import { mutateSheet, readSheet } from "../../../../../../lib/warehouse/pull-store";
import { sheetLinesForGroups } from "../../../../../../lib/warehouse/scan-catalog";
import { identifyForPull } from "../../../../../../lib/warehouse/rfid-service";
import { normalizeRead, splitReads } from "../../../../../../lib/warehouse/scan-queue";
import { sendWarehouseAdd, warehouseAddsEnabled, warehouseForAdd } from "../../../../../../lib/warehouse/warehouse-adds";

export const dynamic = "force-dynamic";

function actorFrom(viewer: { email: string; name: string }): SheetActor {
  return { email: viewer.email, name: viewer.name, at: new Date().toISOString() };
}

function busy(error: unknown): boolean {
  return error instanceof UserFacingError && (error.status === 429 || /limiting requests/i.test(error.message));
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
      const identified: Array<
        | { ok: true; code: string; assetId: string; productId: string; productName: string }
        | { ok: false; code: string; message: string }
      > = [];
      for (const code of pieces) {
        try {
          const found = await identifyForPull(code);
          identified.push(
            found.ok
              ? { ok: true, code, assetId: found.assetId, productId: found.productId, productName: found.productName }
              : { ok: false, code, message: found.message },
          );
        } catch (error) {
          if (busy(error)) {
            if (identified.length > 0) {
              const saved = await mutateSheet(orderId, kind, (sheet) => {
                let current = sheet;
                let effect: "counted" | "duplicate" | "unmatched" | "error" = "error";
                let message = "That scan could not be read.";
                for (const item of identified) {
                  const applied = applyScan(current, lines, actor, item);
                  current = applied.sheet;
                  effect = applied.effect;
                  message = applied.message;
                }
                return { sheet: current, result: { effect, message } };
              });
              return json({
                ok: false,
                transient: true,
                message: "Lasso is busy. Trying again.",
                view: buildPullView(saved.sheet, lines),
              }, 429);
            }
            return json({
              ok: false,
              transient: true,
              message: "Lasso is busy. Trying again.",
              view: buildPullView(existing, lines),
            }, 429);
          }
          identified.push({ ok: false, code, message: friendlyError(error, "That scan could not be checked.") });
        }
      }
      const saved = await mutateSheet(orderId, kind, (sheet) => {
        if (sheet.status !== "active") throw new UserFacingError("Resume the sheet before scanning.", 409);
        let current = sheet;
        let effect: "counted" | "duplicate" | "unmatched" | "error" = "error";
        let message = "That scan could not be read.";
        for (const item of identified) {
          const applied = applyScan(current, lines, actor, item);
          current = applied.sheet;
          effect = applied.effect;
          message = applied.message;
        }
        return { sheet: current, result: { effect, message } };
      });
      return json({ ok: true, effect: saved.result.effect, message: saved.result.message, view: buildPullView(saved.sheet, lines) });
    }

    if (action === "approve") {
      if (existing.status !== "active") return json({ error: "Resume the sheet before adding." }, 409);
      const scanId = typeof body.scanId === "string" ? body.scanId : "";
      const approved = approveAdd(existing, scanId, actor);
      if (!approved.ok) return json({ error: approved.message }, 400);
      let addResult: { status: "pending" | "sent" | "failed"; message: string; lineId?: string } | null = null;
      const warehouseId = warehouseForAdd(lines.map((line) => line.warehouse));
      if (!approved.add.productId) {
        addResult = {
          status: "failed",
          message: "This item has no Lasso product id, so it was not sent.",
        };
      } else if (warehouseAddsEnabled()) {
        const sent = await sendWarehouseAdd({
          orderId,
          productId: approved.add.productId,
          warehouseId,
        });
        addResult = {
          status: sent.sent ? "sent" : sent.failed ? "failed" : "pending",
          message: sent.message,
          lineId: sent.lineId,
        };
      }
      const saved = await mutateSheet(orderId, kind, (sheet) => {
        if (sheet.status !== "active") throw new UserFacingError("Resume the sheet before adding.", 409);
        const nextApproved = approveAdd(sheet, scanId, actor);
        if (!nextApproved.ok) throw new UserFacingError(nextApproved.message, 400);
        let next: PullSheet = nextApproved.sheet;
        if (addResult) next = setAddResult(next, nextApproved.add.id, addResult);
        return { sheet: next, result: next };
      });
      return json({ ok: true, view: buildPullView(saved.sheet, lines) });
    }

    if (action === "pause") {
      const saved = await mutateSheet(orderId, kind, (sheet) => ({ sheet: pauseSheet(sheet, actor.at), result: null }));
      return json({ ok: true, view: buildPullView(saved.sheet, lines) });
    }

    if (action === "resume") {
      const saved = await mutateSheet(orderId, kind, (sheet) => {
        if (sheet.status === "complete") throw new UserFacingError("This sheet is already complete.", 409);
        return { sheet: resumeSheet(sheet), result: null };
      });
      return json({ ok: true, view: buildPullView(saved.sheet, lines) });
    }

    if (action === "override") {
      const issueKey = typeof body.issueKey === "string" ? body.issueKey : "";
      const note = typeof body.note === "string" ? body.note : "";
      const saved = await mutateSheet(orderId, kind, (sheet) => {
        if (sheet.status !== "active") throw new UserFacingError("Resume the sheet before overriding.", 409);
        if (!openIssues(sheet, lines).some((issue) => issue.key === issueKey)) {
          throw new UserFacingError("That item is already resolved.", 400);
        }
        return { sheet: applyOverride(sheet, issueKey, note, actor), result: null };
      });
      return json({ ok: true, view: buildPullView(saved.sheet, lines) });
    }

    if (action === "complete") {
      const saved = await mutateSheet(orderId, kind, (sheet) => {
        const finished = finishSheet(sheet, lines, actor);
        if (!finished.ok) throw new UserFacingError(finished.message, 409);
        return { sheet: finished.sheet, result: null };
      });
      return json({ ok: true, view: buildPullView(saved.sheet, lines) });
    }

    return json({ error: "That action is not on the pull sheet." }, 400);
  } catch (error) {
    return errorResponse(error);
  }
}
