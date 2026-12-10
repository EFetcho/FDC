import assert from "node:assert/strict";
import test from "node:test";
import { SCAN_CHAR_GAP_MS, SCAN_IDLE_MS, SCAN_MIN_LENGTH, emptyScanTiming, noteInputGrowth, stepScan, type ScanTiming } from "./scan-input.ts";

function burst(code: string, gap = 12): { state: ScanTiming; submits: string[] } {
  let state = emptyScanTiming();
  const submits: string[] = [];
  for (let i = 0; i < code.length; i++) {
    const step = stepScan(state, { type: "char", at: i * gap });
    state = step.state;
    if (step.submit) submits.push(step.submit);
  }
  return { state, submits };
}

test("a fast burst submits after the idle gap and not on each character", () => {
  const code = "FD-QSC-1001";
  const played = burst(code);
  assert.deepEqual(played.submits, []);
  assert.equal(played.state.armed, true);
  assert.equal(played.state.fastCount, code.length);
  const idleAt = (code.length - 1) * 12 + SCAN_IDLE_MS;
  const idle = stepScan(played.state, { type: "idle", at: idleAt, value: code });
  assert.equal(idle.submit, code);
  assert.equal(idle.state.armed, false);
  assert.equal(idle.state.lastSubmit, code);
});

test("four fast characters are enough and three are not", () => {
  const short = burst("ABC");
  assert.equal(short.state.armed, false);
  assert.equal(stepScan(short.state, { type: "idle", at: 500, value: "ABC" }).submit, null);

  const ready = burst("ABCD");
  assert.equal(ready.state.fastCount, SCAN_MIN_LENGTH);
  assert.equal(stepScan(ready.state, { type: "idle", at: 500, value: "ABCD" }).submit, "ABCD");
});

test("Enter or Tab after a burst does not submit again", () => {
  const code = "E280116060000209A1B2C3D4";
  const played = burst(code, 8);
  const at = code.length * 8;
  const entered = stepScan(played.state, { type: "terminator", at, value: code });
  assert.equal(entered.submit, code);

  const idle = stepScan(entered.state, { type: "idle", at: at + SCAN_IDLE_MS, value: code });
  assert.equal(idle.submit, null);
  const tab = stepScan(entered.state, { type: "terminator", at: at + 20, value: code });
  assert.equal(tab.submit, null);
  const empty = stepScan(entered.state, { type: "terminator", at: at + 30, value: "  " });
  assert.equal(empty.submit, null);
});

test("an idle submit also swallows a following Enter", () => {
  const code = "FD-EPSON-2002";
  const played = burst(code);
  const idle = stepScan(played.state, { type: "idle", at: 400, value: `  ${code}  ` });
  assert.equal(idle.submit, code);
  const entered = stepScan(idle.state, { type: "terminator", at: 420, value: code });
  assert.equal(entered.submit, null);
  const again = burst(code);
  const second = stepScan(again.state, { type: "idle", at: 900, value: code });
  assert.equal(second.submit, code);
});

test("normal typing does not auto-submit and Enter still does", () => {
  let state = emptyScanTiming();
  const word = "HELLO";
  const gaps = [0, 180, 420, 700, 1100];
  for (let i = 0; i < word.length; i++) {
    const typed = stepScan(state, { type: "char", at: gaps[i] });
    state = typed.state;
    assert.equal(typed.submit, null);
    assert.equal(state.armed, false);
    const idle = stepScan(state, { type: "idle", at: gaps[i] + SCAN_IDLE_MS, value: word.slice(0, i + 1) });
    state = idle.state;
    assert.equal(idle.submit, null);
  }
  const entered = stepScan(state, { type: "terminator", at: 1400, value: word });
  assert.equal(entered.submit, word);
});

test("one input event that dumps a barcode submits after the idle gap", () => {
  const code = "FD-QSC-1001";
  const noted = noteInputGrowth(emptyScanTiming(), { at: 0, added: code.length });
  assert.equal(noted.armIdle, true);
  assert.equal(noted.state.armed, true);
  assert.equal(noted.state.fastCount, code.length);
  const idle = stepScan(noted.state, { type: "idle", at: SCAN_IDLE_MS, value: code });
  assert.equal(idle.submit, code);
});

test("fast one-character input events arm auto-submit without keydown", () => {
  let state = emptyScanTiming();
  const code = "ABCD";
  for (let i = 0; i < code.length; i++) {
    const noted = noteInputGrowth(state, { at: i * 10, added: 1 });
    assert.equal(noted.armIdle, true);
    state = noted.state;
  }
  assert.equal(state.armed, true);
  assert.equal(state.fastCount, SCAN_MIN_LENGTH);
  assert.equal(stepScan(state, { type: "idle", at: 500, value: code }).submit, code);
});

test("slow one-character input events wait for Enter", () => {
  let state = emptyScanTiming();
  const word = "HELLO";
  for (let i = 0; i < word.length; i++) {
    const noted = noteInputGrowth(state, { at: i * 200, added: 1 });
    state = noted.state;
    const idle = stepScan(state, { type: "idle", at: i * 200 + SCAN_IDLE_MS, value: word.slice(0, i + 1) });
    state = idle.state;
    assert.equal(idle.submit, null);
  }
  assert.equal(state.armed, false);
  assert.equal(stepScan(state, { type: "terminator", at: 2000, value: word }).submit, word);
});

test("a short input chunk does not auto-submit", () => {
  const noted = noteInputGrowth(emptyScanTiming(), { at: 0, added: 3 });
  assert.equal(noted.armIdle, true);
  assert.equal(noted.state.armed, false);
  assert.equal(stepScan(noted.state, { type: "idle", at: SCAN_IDLE_MS, value: "ABC" }).submit, null);
});

test("deleting the scan box disarms auto-submit", () => {
  const noted = noteInputGrowth(emptyScanTiming(), { at: 0, added: 12 });
  assert.equal(noted.state.armed, true);
  const cleared = noteInputGrowth(noted.state, { at: 50, added: -12 });
  assert.equal(cleared.armIdle, false);
  assert.equal(cleared.state.armed, false);
  assert.equal(stepScan(cleared.state, { type: "idle", at: 300, value: "" }).submit, null);
});

test("a gap slower than a scanner starts the burst count over", () => {
  let state = emptyScanTiming();
  for (let i = 0; i < 5; i++) {
    state = stepScan(state, { type: "char", at: i * 10 }).state;
  }
  assert.equal(state.armed, true);
  state = stepScan(state, { type: "char", at: 5 * 10 + SCAN_CHAR_GAP_MS + 1 }).state;
  assert.equal(state.armed, false);
  assert.equal(state.fastCount, 1);
  assert.equal(stepScan(state, { type: "idle", at: 900, value: "ABCDEF" }).submit, null);
});
