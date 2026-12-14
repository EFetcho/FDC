import { normalizeRead, splitReads } from "./scan-queue";

/** How long a wand hit still counts toward the meter. */
export const FIND_WINDOW_MS = 2000;

export const BEEP_BASE_HZ = 620;
export const BEEP_STEP_HZ = 90;
export const BEEP_MAX_HITS = 8;
export const BEEP_MS = 70;

/**
 * Hits whose timestamp is inside the window, including one exactly windowMs old.
 * The scan box only receives tag text, so this count is the proximity signal.
 */
export function hitsInWindow(stamps: readonly number[], now: number, windowMs = FIND_WINDOW_MS): number {
  if (!Number.isFinite(now) || !Number.isFinite(windowMs) || windowMs < 0) return 0;
  const start = now - windowMs;
  let count = 0;
  for (const stamp of stamps) {
    if (stamp >= start && stamp <= now) count += 1;
  }
  return count;
}

export function pruneHits(stamps: readonly number[], now: number, windowMs = FIND_WINDOW_MS): number[] {
  if (!Number.isFinite(now) || !Number.isFinite(windowMs) || windowMs < 0) return [];
  const start = now - windowMs;
  return stamps.filter((stamp) => stamp >= start && stamp <= now);
}

/** Louder in pitch as the tag is heard more often. Silent when nothing was heard. */
export function beepTone(hits: number): { frequency: number; ms: number } | null {
  if (!Number.isFinite(hits) || hits <= 0) return null;
  const step = Math.min(Math.floor(hits), BEEP_MAX_HITS);
  return { frequency: BEEP_BASE_HZ + (step - 1) * BEEP_STEP_HZ, ms: BEEP_MS };
}

export function tagsMatch(heard: string, target: string): boolean {
  const left = normalizeRead(heard);
  const right = normalizeRead(target);
  if (!left || !right) return false;
  return left.toLowerCase() === right.toLowerCase();
}

/** How many times the target tag appears in one wedge burst. Other tags add nothing. */
export function targetHitsInBurst(raw: string, target: string): number {
  if (!target.trim()) return 0;
  return splitReads(raw).filter((piece) => tagsMatch(piece, target)).length;
}
