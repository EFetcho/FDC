"use client";

import { useEffect, useRef, useState } from "react";
import { beepTone, hitsInWindow, pruneHits, targetHitsInBurst } from "../../lib/warehouse/find-rate";
import { isEpc } from "../../lib/warehouse/rfid";
import { normalizeRead, splitReads } from "../../lib/warehouse/scan-queue";
import { fetchAssetRead, type AssetItem } from "./asset-read";
import { ScanField, type ScanFieldHandle } from "./ScanField";
import { useScanFocus } from "./useScanFocus";

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

function firstCode(raw: string): string {
  return normalizeRead(splitReads(raw)[0] ?? "");
}

export default function FindIt({
  target,
  onTarget,
}: {
  target: string;
  onTarget: (code: string) => void;
}) {
  const fieldRef = useRef<ScanFieldHandle>(null);
  useScanFocus(fieldRef, { enabled: true });
  const audio = useRef<AudioContext | null>(null);
  const stamps = useRef<number[]>([]);
  const listenFor = useRef("");
  const [soundOn, setSoundOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState<AssetItem | null>(null);
  const [note, setNote] = useState("");
  const [listening, setListening] = useState(false);
  const [listenLabel, setListenLabel] = useState("");
  const [hits, setHits] = useState(0);
  const [lit, setLit] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function unlock() {
    const AudioCtor = window.AudioContext || (window as AudioWindow).webkitAudioContext;
    if (!AudioCtor) return;
    if (!audio.current) audio.current = new AudioCtor();
    void audio.current.resume().then(() => {
      setSoundOn(audio.current?.state === "running");
    });
  }

  function beep(count: number) {
    const tone = beepTone(count);
    const ctx = audio.current;
    if (!tone || !ctx || ctx.state !== "running") return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = tone.frequency;
      const start = ctx.currentTime;
      const end = start + tone.ms / 1000;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    } catch {
      // A missed beep still leaves the hit on the meter.
    }
  }

  function flash() {
    setLit(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setLit(false), 180);
  }

  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  useEffect(() => {
    const code = target.trim();
    stamps.current = [];
    setHits(0);
    setLit(false);
    if (!code) {
      listenFor.current = "";
      setListenLabel("");
      setListening(false);
      setItem(null);
      setNote("");
      setBusy(false);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setListenLabel("");
    setListening(false);
    setItem(null);
    setNote("");
    void fetchAssetRead(code, true).then((result) => {
      if (cancelled) return;
      setBusy(false);
      const exact = normalizeRead(code) || code;
      if (result.ok && !result.unknown) {
        const listen = result.item.listenCode || exact;
        listenFor.current = listen;
        setListenLabel(listen);
        setItem(result.item);
        setNote(isEpc(listen) ? "" : "This unit has no RFID tag yet. The wand reads RFID codes, so it will not call this one out.");
      } else if (result.ok) {
        listenFor.current = exact;
        setListenLabel(exact);
        setItem(null);
        setNote("Not in Lasso. Listening for this exact code.");
      } else {
        listenFor.current = exact;
        setListenLabel(exact);
        setItem(null);
        setNote(`${result.message} Listening for this exact code.`);
      }
      setListening(true);
      fieldRef.current?.focus();
    });
    return () => {
      cancelled = true;
    };
  }, [target]);

  useEffect(() => {
    if (!listening) return;
    const timer = window.setInterval(() => {
      const now = performance.now();
      stamps.current = pruneHits(stamps.current, now);
      setHits(hitsInWindow(stamps.current, now));
    }, 200);
    return () => window.clearInterval(timer);
  }, [listening]);

  function onScan(raw: string) {
    if (!listening || !listenFor.current) {
      const code = firstCode(raw);
      if (!code) return;
      onTarget(code);
      return;
    }
    const added = targetHitsInBurst(raw, listenFor.current);
    if (added < 1) return;
    const now = performance.now();
    for (let index = 0; index < added; index += 1) stamps.current.push(now);
    const count = hitsInWindow(stamps.current, now);
    setHits(count);
    flash();
    beep(count);
  }

  const meter = Math.min(hits, 8) / 8;
  const title = item?.productName || (listening ? "Listening" : "Find a tag");

  return (
    <div className={lit ? "wh-stack wh-find hit" : "wh-stack wh-find"} onPointerDown={unlock}>
      <p className="wh-lead">Scan or type the asset tag or RFID code. Other tags are ignored. This does not change Lasso.</p>
      <section className="wh-asset" aria-label="Find">
        <h2 className="wh-item-name">{busy ? "Looking up…" : title}</h2>
        {item?.assetTag ? <p>Asset tag {item.assetTag}</p> : null}
        {listening && listenLabel ? <p>Listening for {listenLabel}</p> : null}
        {note ? <p className="wh-rf-note">{note}</p> : null}
        {listening ? (
          <>
            <p className="wh-meter-num" role="status">{hits}</p>
            <p className="wh-rf-note">Hits in the last 2 seconds. More hits, faster and higher beeps.</p>
            <div className="wh-meter" aria-hidden="true"><span style={{ width: `${meter * 100}%` }} /></div>
            <p className="wh-rf-note">Set RF power to Low for a tighter range. The wand does not send signal strength.</p>
            {soundOn ? null : <button className="wh-go" type="button" onClick={unlock}>Tap for sound</button>}
          </>
        ) : null}
      </section>
      <form
        className="wh-stack"
        onSubmit={(event) => {
          event.preventDefault();
          fieldRef.current?.submit();
        }}
      >
        <label className="wh-field">
          {listening ? "Wand reads" : "Asset tag or RFID"}
          <ScanField
            ref={fieldRef}
            name="target"
            autoFocus
            aria-label={listening ? "Wand reads" : "Asset tag or RFID"}
            disabled={busy}
            onScan={onScan}
          />
        </label>
        {listening ? (
          <button className="wh-secondary" type="button" onClick={() => onTarget("")}>Pick another</button>
        ) : (
          <button className="wh-go" type="submit" disabled={busy}>{busy ? "Looking up…" : "Start finding"}</button>
        )}
      </form>
    </div>
  );
}
