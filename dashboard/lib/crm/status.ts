import { addDays, dateKey, diffDays } from "../time";
import type { Deal, FollowUpStatus, Stage } from "./types";
import { STAGES } from "./types";

/** Close odds used for the weighted forecast. Open stages only. */
export const STAGE_WEIGHT: Record<Stage, number> = {
  "New Lead": 0.05,
  Contacted: 0.1,
  "Discovery / Site Visit": 0.2,
  "Quote Sent": 0.5,
  Negotiating: 0.8,
  Won: 1,
  Lost: 0,
  Nurture: 0.1,
};

export const SNOOZE_AFTER_DAYS = 30;
export const STALE_QUOTE_DAYS = 5;

export const FOLLOW_UP_PRESETS = [
  { id: "tomorrow", label: "Tomorrow", days: 1 },
  { id: "3d", label: "3 days", days: 3 },
  { id: "1w", label: "1 week", days: 7 },
  { id: "1m", label: "1 mo", months: 1 },
  { id: "3m", label: "3 mo", months: 3 },
  { id: "6m", label: "6 mo", months: 6 },
  { id: "1y", label: "1 year", months: 12 },
] as const;

export type FollowUpPresetId = (typeof FOLLOW_UP_PRESETS)[number]["id"];

const CLOSED = new Set<Stage>(["Won", "Lost"]);

export function isOpenStage(stage: Stage): boolean {
  return !CLOSED.has(stage);
}

export function addMonths(key: string, months: number): string {
  const [year, month, day] = key.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  const y = cursor.getUTCFullYear();
  const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
  const d = String(clamped).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function presetDate(today: string, preset: FollowUpPresetId): string {
  const found = FOLLOW_UP_PRESETS.find((item) => item.id === preset);
  if (!found) return today;
  if ("days" in found) return addDays(today, found.days);
  return addMonths(today, found.months);
}

export function rebookDate(today: string, months: 9 | 10): string {
  return addMonths(today, months);
}

type StatusInput = {
  stage: Stage;
  followUpDate?: string;
  lastActivityAt?: string;
};

/**
 * Badge from the reminder date, the stage, and recent activity.
 * A scheduled reminder wins. With no reminder, an open lead is Inactive
 * (nothing scheduled, or no recent activity to keep it warm).
 * Lost deals stay Inactive. A missed reminder on any other stage, including
 * a won event's rebooking, is Overdue.
 */
export function followUpStatus(deal: StatusInput, today: string): FollowUpStatus {
  if (deal.followUpDate) {
    const delta = diffDays(deal.followUpDate, today);
    if (delta < 0) return deal.stage === "Lost" ? "Inactive" : "Overdue";
    if (delta === 0) return "Due Today";
    if (delta <= SNOOZE_AFTER_DAYS) return "On Track";
    return "Snoozed / Future";
  }
  return "Inactive";
}

export function isStaleQuote(deal: Pick<Deal, "stage" | "lastActivityAt">, today: string): boolean {
  if (deal.stage !== "Quote Sent" && deal.stage !== "Negotiating") return false;
  const last = dateKey(new Date(deal.lastActivityAt));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last)) return true;
  return diffDays(today, last) >= STALE_QUOTE_DAYS;
}

export type Kpis = {
  openPipeline: number;
  weighted: number;
  overdue: number;
  dueToday: number;
  wonYtd: number;
  year: string;
};

export function pipelineKpis(deals: Deal[], today: string): Kpis {
  const year = today.slice(0, 4);
  let openPipeline = 0;
  let weighted = 0;
  let overdue = 0;
  let dueToday = 0;
  let wonYtd = 0;
  for (const deal of deals) {
    const status = followUpStatus(deal, today);
    if (status === "Overdue") overdue += 1;
    if (status === "Due Today") dueToday += 1;
    if (isOpenStage(deal.stage)) {
      openPipeline += deal.value;
      weighted += deal.value * STAGE_WEIGHT[deal.stage];
    }
    if (deal.stage === "Won" && (deal.wonAt ?? "").startsWith(year)) wonYtd += deal.value;
  }
  return {
    openPipeline,
    weighted: Math.round(weighted),
    overdue,
    dueToday,
    wonYtd,
    year,
  };
}

export function stageLabelWeight(stage: Stage): string {
  return `${Math.round(STAGE_WEIGHT[stage] * 100)}%`;
}

export const STAGE_ORDER = STAGES;
