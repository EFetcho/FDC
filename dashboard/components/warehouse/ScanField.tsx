"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { SCAN_IDLE_MS, emptyScanTiming, stepScan, type ScanTiming } from "../../lib/warehouse/scan-input";

export type ScanFieldHandle = {
  focus: () => void;
  submit: () => void;
};

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "defaultValue"> & {
  onScan: (value: string) => void;
};

/**
 * A warehouse scan box. A keyboard wedge that does not send Enter still submits
 * after a fast burst. A person can type and press Enter, or use the button.
 */
export const ScanField = forwardRef<ScanFieldHandle, Props>(function ScanField({ onScan, onKeyDown, disabled, ...props }, forwarded) {
  const inputRef = useRef<HTMLInputElement>(null);
  const timing = useRef<ScanTiming>(emptyScanTiming());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  function cancelIdle() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }

  useEffect(() => cancelIdle, []);

  function take(kind: "idle" | "terminator") {
    const input = inputRef.current;
    const value = input?.value ?? "";
    const result = stepScan(timing.current, { type: kind, at: performance.now(), value });
    timing.current = result.state;
    if (!result.submit) return;
    if (input) {
      input.value = "";
      input.focus();
    }
    onScanRef.current(result.submit);
  }

  useImperativeHandle(forwarded, () => ({
    focus() {
      inputRef.current?.focus();
    },
    submit() {
      cancelIdle();
      take("terminator");
    },
  }));

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      cancelIdle();
      take("terminator");
      return;
    }
    if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return;
    const noted = stepScan(timing.current, { type: "char", at: performance.now() });
    timing.current = noted.state;
    cancelIdle();
    timer.current = setTimeout(() => take("idle"), SCAN_IDLE_MS);
  }

  return (
    <input
      {...props}
      ref={inputRef}
      disabled={disabled}
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="go"
      onKeyDown={onKey}
    />
  );
});
