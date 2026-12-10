"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type FormEvent, type InputHTMLAttributes, type KeyboardEvent } from "react";
import { SCAN_IDLE_MS, emptyScanTiming, noteInputGrowth, stepScan, type ScanTiming } from "../../lib/warehouse/scan-input";

export type ScanFieldHandle = {
  focus: () => void;
  submit: () => void;
  /** Append wedge text that arrived while this box was not focused. */
  pushText: (text: string) => void;
};

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "defaultValue"> & {
  onScan: (value: string) => void;
};

/**
 * A warehouse scan box. A keyboard wedge that does not send Enter still submits
 * after a fast burst, including when Chrome reports key "Unidentified" or the
 * whole code arrives in one input event. A person can type and press Enter.
 */
export const ScanField = forwardRef<ScanFieldHandle, Props>(function ScanField({ onScan, onKeyDown, disabled, placeholder, ...props }, forwarded) {
  const inputRef = useRef<HTMLInputElement>(null);
  const timing = useRef<ScanTiming>(emptyScanTiming());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onScanRef = useRef(onScan);
  const valueLen = useRef(0);
  const keyed = useRef(0);
  const [focused, setFocused] = useState(false);
  onScanRef.current = onScan;

  function cancelIdle() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }

  function armIdle() {
    cancelIdle();
    timer.current = setTimeout(() => take("idle"), SCAN_IDLE_MS);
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
      valueLen.current = 0;
      keyed.current = 0;
      input.focus();
    }
    onScanRef.current(result.submit);
  }

  function acceptGrowth(added: number) {
    const noted = noteInputGrowth(timing.current, { at: performance.now(), added });
    timing.current = noted.state;
    if (noted.armIdle) armIdle();
  }

  useImperativeHandle(forwarded, () => ({
    focus() {
      inputRef.current?.focus();
    },
    submit() {
      cancelIdle();
      take("terminator");
    },
    pushText(text: string) {
      const input = inputRef.current;
      if (!input || input.disabled || !text) return;
      input.focus();
      input.value += text;
      valueLen.current = input.value.length;
      acceptGrowth(text.length);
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
    keyed.current += 1;
    const noted = stepScan(timing.current, { type: "char", at: performance.now() });
    timing.current = noted.state;
    armIdle();
  }

  function onInput(event: FormEvent<HTMLInputElement>) {
    if (disabled) return;
    const value = event.currentTarget.value;
    const grew = value.length - valueLen.current;
    valueLen.current = value.length;
    const fromKeys = keyed.current;
    keyed.current = 0;
    if (grew < 0) {
      acceptGrowth(grew);
      return;
    }
    const added = grew - fromKeys;
    if (added <= 0) return;
    acceptGrowth(added);
  }

  const hint = !disabled && !focused ? "Tap here to scan" : placeholder;

  return (
    <input
      {...props}
      ref={inputRef}
      disabled={disabled}
      placeholder={hint}
      data-scan-field="true"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="go"
      onKeyDown={onKey}
      onInput={onInput}
      onFocus={(event) => {
        setFocused(true);
        props.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        props.onBlur?.(event);
      }}
    />
  );
});
