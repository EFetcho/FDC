import { UserFacingError } from "../errors";
import type { CustomLine, LineOverride, RoomAnswers } from "./types";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function readAnswers(value: unknown): RoomAnswers {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new UserFacingError("Room answers are missing.");
  const row = value as Record<string, unknown>;
  const tier = row.tier === "large" ? "large" : row.tier === "small" ? "small" : null;
  const videoControl = row.videoControl === "boh" ? "boh" : row.videoControl === "foh" ? "foh" : null;
  const routingSide = row.routingSide === "left" || row.routingSide === "right" || row.routingSide === "back" ? row.routingSide : null;
  const powerSetup = row.powerSetup === "distro" || row.powerSetup === "wall" ? row.powerSetup : null;
  if (!tier || !videoControl || !routingSide || !powerSetup) throw new UserFacingError("Room answers are incomplete.");
  const crossings = typeof row.walkwayCrossings === "number" ? row.walkwayCrossings : Number(row.walkwayCrossings);
  return {
    tier,
    videoControl,
    routingSide,
    walkwayCrossings: Number.isFinite(crossings) ? Math.max(0, Math.min(20, Math.floor(crossings))) : 0,
    heavyWalkway: row.heavyWalkway === true,
    flownTruss: row.flownTruss === true,
    powerSetup,
    useSdiSnake: row.useSdiSnake === true,
    includeFiber: row.includeFiber === true,
    notes: text(row.notes).slice(0, 2000),
    diagramUrl: text(row.diagramUrl).slice(0, 500),
  };
}

export function readOverrides(value: unknown): LineOverride[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new UserFacingError("Line edits are not valid.");
  return value.slice(0, 200).map((item) => {
    if (!item || typeof item !== "object") throw new UserFacingError("A line edit is not valid.");
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id.trim()) throw new UserFacingError("A line edit is missing its id.");
    const edit: LineOverride = { id: row.id.trim() };
    if (typeof row.quantity === "number" && Number.isFinite(row.quantity)) edit.quantity = Math.max(0, Math.floor(row.quantity));
    if (row.productId === null) edit.productId = null;
    if (typeof row.productId === "number" && Number.isFinite(row.productId)) edit.productId = Math.floor(row.productId);
    if (typeof row.notes === "string") edit.notes = row.notes.slice(0, 500);
    if (row.removed === true) edit.removed = true;
    return edit;
  });
}

export function readCustomLines(value: unknown): CustomLine[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new UserFacingError("Added lines are not valid.");
  return value.slice(0, 50).map((item, index) => {
    if (!item || typeof item !== "object") throw new UserFacingError("An added line is not valid.");
    const row = item as Record<string, unknown>;
    const productId = typeof row.productId === "number" && Number.isFinite(row.productId) ? Math.floor(row.productId) : null;
    const quantity = typeof row.quantity === "number" && Number.isFinite(row.quantity) ? Math.max(0, Math.floor(row.quantity)) : 1;
    return {
      id: typeof row.id === "string" && row.id.trim() ? row.id.trim() : `custom-${index}`,
      productId,
      name: text(row.name).slice(0, 180) || "Added line",
      quantity,
      notes: text(row.notes).slice(0, 500),
    };
  });
}
