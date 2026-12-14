import assert from "node:assert/strict";
import test from "node:test";
import {
  BEEP_BASE_HZ,
  BEEP_MAX_HITS,
  BEEP_MS,
  BEEP_STEP_HZ,
  beepTone,
  hitsInWindow,
  pruneHits,
  targetHitsInBurst,
} from "./find-rate.ts";

const TARGET = "E280116060000209A1B2C3D4";
const OTHER = "E280116060000209A1B2C3D5";

test("the meter counts hits from the last 2 seconds, including the edge", () => {
  const now = 5_000;
  const stamps = [now - 2000, now - 1999, now - 2001, now, now + 1];
  assert.equal(hitsInWindow(stamps, now), 3);
  assert.deepEqual(pruneHits(stamps, now), [now - 2000, now - 1999, now]);
  assert.equal(hitsInWindow([], now), 0);
});

test("the beep rises with the hit count and stays silent at zero", () => {
  assert.equal(beepTone(0), null);
  assert.deepEqual(beepTone(1), { frequency: BEEP_BASE_HZ, ms: BEEP_MS });
  assert.equal(beepTone(2)?.frequency, BEEP_BASE_HZ + BEEP_STEP_HZ);
  assert.equal(beepTone(BEEP_MAX_HITS)?.frequency, BEEP_BASE_HZ + (BEEP_MAX_HITS - 1) * BEEP_STEP_HZ);
  assert.equal(beepTone(40)?.frequency, beepTone(BEEP_MAX_HITS)?.frequency);
});

test("only the target tag in a burst counts", () => {
  assert.equal(targetHitsInBurst(`${OTHER}\n${TARGET.toLowerCase()}\n${OTHER}`, TARGET), 1);
  assert.equal(targetHitsInBurst(`${TARGET}\n${TARGET}`, TARGET), 2);
  assert.equal(targetHitsInBurst(`${OTHER}\nFD-QSC-1001`, TARGET), 0);
  assert.equal(targetHitsInBurst(TARGET, ""), 0);
});
