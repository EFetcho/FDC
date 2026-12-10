"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { ScanFieldHandle } from "./ScanField";

function isScanBox(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.scanField === "true";
}

function isLiveEditable(target: EventTarget | null): boolean {
  if (target instanceof HTMLSelectElement) return !target.disabled;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return !target.disabled && !target.readOnly;
  }
  return target instanceof HTMLElement && target.isContentEditable;
}

function nothingFocused(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || active === document.documentElement;
}

function isScannerKey(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (event.key === "Enter" || event.key === "Tab" || event.key === "Unidentified") return true;
  return event.key.length === 1;
}

/**
 * Keep a scan box ready on a handheld. After a tap that does not land in
 * another text field, focus returns here. Bursts typed at the page are
 * poured into the box. When scanning is off, those bursts are reported.
 */
export function useScanFocus(
  fieldRef: RefObject<ScanFieldHandle | null>,
  options: { enabled: boolean; onBlockedScan?: () => void },
) {
  const enabled = options.enabled;
  const blockedRef = useRef(options.onBlockedScan);
  blockedRef.current = options.onBlockedScan;

  useEffect(() => {
    function refocus() {
      if (!enabled) return;
      const active = document.activeElement;
      if (isScanBox(active)) return;
      if (isLiveEditable(active)) return;
      fieldRef.current?.focus();
    }

    function onPointerUp(event: PointerEvent) {
      const target = event.target;
      if (isScanBox(target) || isLiveEditable(target)) return;
      window.setTimeout(refocus, 0);
    }

    function onKey(event: KeyboardEvent) {
      if (!nothingFocused() || !isScannerKey(event)) return;
      if (!enabled) {
        event.preventDefault();
        blockedRef.current?.();
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        fieldRef.current?.focus();
        fieldRef.current?.submit();
        return;
      }
      if (event.key.length === 1) {
        event.preventDefault();
        fieldRef.current?.pushText(event.key);
        return;
      }
      fieldRef.current?.focus();
    }

    function onBeforeInput(event: InputEvent) {
      if (!nothingFocused()) return;
      const text = event.data;
      if (!text) return;
      event.preventDefault();
      if (!enabled) {
        blockedRef.current?.();
        return;
      }
      fieldRef.current?.pushText(text);
    }

    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("keydown", onKey);
    document.addEventListener("beforeinput", onBeforeInput);
    return () => {
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("beforeinput", onBeforeInput);
    };
  }, [enabled, fieldRef]);
}
