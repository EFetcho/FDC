/** Max gap between characters that still counts as one scanner burst. */
export const SCAN_CHAR_GAP_MS = 50;
/** A burst must be at least this long before it can submit on its own. */
export const SCAN_MIN_LENGTH = 4;
/** Quiet time after a burst before it is submitted. */
export const SCAN_IDLE_MS = 200;

export type ScanTiming = {
  lastAt: number | null;
  fastCount: number;
  armed: boolean;
  lastSubmit: string | null;
};

export type ScanAction =
  | { type: "char"; at: number }
  | { type: "idle"; at: number; value: string }
  | { type: "terminator"; at: number; value: string };

export type InputGrowth = { at: number; added: number };

export function emptyScanTiming(): ScanTiming {
  return { lastAt: null, fastCount: 0, armed: false, lastSubmit: null };
}

function disarm(state: ScanTiming, lastSubmit: string | null): ScanTiming {
  return { lastAt: null, fastCount: 0, armed: false, lastSubmit };
}

/**
 * One keystroke or the quiet gap after a run of them.
 * A scanner burst submits on the idle gap. A person still has to press Enter or Tab.
 * Enter or Tab after that burst does not submit a second time.
 */
export function stepScan(state: ScanTiming, action: ScanAction): { state: ScanTiming; submit: string | null } {
  if (action.type === "char") {
    const gap = state.lastAt == null ? Number.POSITIVE_INFINITY : action.at - state.lastAt;
    const fast = gap >= 0 && gap <= SCAN_CHAR_GAP_MS;
    const fastCount = fast ? state.fastCount + 1 : 1;
    return {
      state: {
        lastAt: action.at,
        fastCount,
        armed: fastCount >= SCAN_MIN_LENGTH,
        // A new character starts a new scan, so the same code can be scanned again.
        lastSubmit: null,
      },
      submit: null,
    };
  }

  const value = action.value.trim();
  if (!value || state.lastSubmit === value) {
    return { state: disarm(state, state.lastSubmit), submit: null };
  }
  if (action.type === "idle") {
    if (!state.armed || value.length < SCAN_MIN_LENGTH) return { state, submit: null };
    return { state: disarm(state, value), submit: value };
  }
  return { state: disarm(state, value), submit: value };
}

/**
 * Characters that arrived through an input event instead of a printable keydown.
 * A wedge can insert the whole code at once, or send key "Unidentified" per character.
 * One new character uses the same fast-gap rule as a key. Several at once are a burst.
 */
export function noteInputGrowth(state: ScanTiming, input: InputGrowth): { state: ScanTiming; armIdle: boolean } {
  if (input.added <= 0) {
    return {
      state: { lastAt: input.at, fastCount: 0, armed: false, lastSubmit: null },
      armIdle: false,
    };
  }
  if (input.added === 1) {
    const stepped = stepScan(state, { type: "char", at: input.at });
    return { state: stepped.state, armIdle: true };
  }
  const gap = state.lastAt == null ? Number.POSITIVE_INFINITY : input.at - state.lastAt;
  const fast = gap >= 0 && gap <= SCAN_CHAR_GAP_MS;
  const fastCount = fast ? state.fastCount + input.added : input.added;
  return {
    state: {
      lastAt: input.at,
      fastCount,
      armed: fastCount >= SCAN_MIN_LENGTH,
      lastSubmit: null,
    },
    armIdle: true,
  };
}
