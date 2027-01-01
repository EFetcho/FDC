"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import WiringBoard from "./WiringBoard";
import type { TitleMeta } from "./SignalDiagram";
import type { CableLine, CablePackage, CustomLine, GearLine, LineOverride, RoomAnswers } from "../../lib/cable-package/types";

type Choice = { id: number; name: string };

type Preview = {
  groupName: string;
  locked: boolean;
  writesEnabled: boolean;
  refused: string | null;
  lines: { productId: number; name: string; quantity: number; post: Record<string, unknown>; patch: Record<string, unknown> }[];
};

type PushLine = { name: string; quantity: number; productId: number; lineId?: string };
type PushFailed = { name: string; productId: number; reason: string };
type PushOutcome = {
  added: PushLine[];
  alreadyThere: PushLine[];
  failed: PushFailed[];
  rolledBack: boolean;
};

export default function RoomPlanner({
  orderId,
  roomId,
  roomName,
  copies,
  gear,
  flowed,
  initialAnswers,
  initialPackage,
  initialOverrides,
  initialCustomLines,
  choices,
  locked,
  diagramMeta,
}: {
  orderId: string;
  roomId: string;
  roomName: string;
  copies: number;
  gear: GearLine[];
  flowed: GearLine[];
  initialAnswers: RoomAnswers;
  initialPackage: CablePackage;
  initialOverrides: LineOverride[];
  initialCustomLines: CustomLine[];
  choices: Choice[];
  locked: boolean;
  diagramMeta: Omit<TitleMeta, "page">;
}) {
  const [answers, setAnswers] = useState(initialAnswers);
  const [pkg, setPkg] = useState(initialPackage);
  const [overrides, setOverrides] = useState<LineOverride[]>(initialOverrides);
  const [customLines, setCustomLines] = useState<CustomLine[]>(initialCustomLines);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pushOutcome, setPushOutcome] = useState<PushOutcome | null>(null);
  const [addSku, setAddSku] = useState(choices[0]?.id ?? 0);
  const pushLock = useRef(false);

  const gearSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of gear) counts.set(line.name, (counts.get(line.name) ?? 0) + line.quantity);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [gear]);

  function patchAnswer<K extends keyof RoomAnswers>(key: K, value: RoomAnswers[K]) {
    setAnswers((current) => ({ ...current, [key]: value }));
  }

  async function post(url: string, body: unknown) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
    if (!response.ok) {
      const error = new Error(data.error || "That did not save.") as Error & { data?: Record<string, unknown> };
      error.data = data;
      throw error;
    }
    return data;
  }

  async function recalculate() {
    setBusy(true);
    setStatus("");
    try {
      const data = await post("/api/cables/calculate", { orderId, roomId, answers, overrides, customLines });
      setPkg(data.pkg as CablePackage);
      setStatus("Package updated from these answers.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The package could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setStatus("");
    try {
      const data = await post("/api/cables/plans", { orderId, roomId, answers, overrides, customLines });
      setPkg(data.pkg as CablePackage);
      setStatus("Draft saved. You can come back and change it before anything is sent to Lasso.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The draft could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function dryRun(live: boolean) {
    if (pushLock.current) return;
    pushLock.current = true;
    setBusy(true);
    setPushing(live);
    setStatus("");
    if (live) setPushOutcome(null);
    try {
      await post("/api/cables/plans", { orderId, roomId, answers, overrides, customLines });
      const data = await post("/api/cables/push", { orderId, roomId, live });
      setPreview(data.preview as Preview);
      if (live && data.dryRun !== true) {
        setPushOutcome({
          added: Array.isArray(data.added) ? (data.added as PushLine[]) : [],
          alreadyThere: Array.isArray(data.alreadyThere) ? (data.alreadyThere as PushLine[]) : [],
          failed: Array.isArray(data.failed) ? (data.failed as PushFailed[]) : [],
          rolledBack: data.rolledBack === true,
        });
      }
      setStatus(typeof data.message === "string" ? data.message : "Preview ready.");
    } catch (error) {
      const data = error instanceof Error ? (error as Error & { data?: Record<string, unknown> }).data : undefined;
      if (live && data && (Array.isArray(data.added) || Array.isArray(data.failed))) {
        setPreview((data.preview as Preview) ?? preview);
        setPushOutcome({
          added: Array.isArray(data.added) ? (data.added as PushLine[]) : [],
          alreadyThere: Array.isArray(data.alreadyThere) ? (data.alreadyThere as PushLine[]) : [],
          failed: Array.isArray(data.failed) ? (data.failed as PushFailed[]) : [],
          rolledBack: data.rolledBack === true,
        });
      }
      setStatus(error instanceof Error ? error.message : "The Lasso preview could not be built.");
    } finally {
      pushLock.current = false;
      setPushing(false);
      setBusy(false);
    }
  }

  function editLine(line: CableLine, patch: Partial<LineOverride>) {
    if (customLines.some((row) => row.id === line.id)) {
      setCustomLines((current) =>
        current.map((row) =>
          row.id === line.id
            ? {
                ...row,
                quantity: patch.quantity ?? row.quantity,
                notes: patch.notes ?? row.notes,
                productId: patch.productId === undefined ? row.productId : patch.productId,
                name: choices.find((choice) => choice.id === (patch.productId ?? row.productId))?.name ?? row.name,
              }
            : row,
        ),
      );
    } else {
      setOverrides((current) => {
        const rest = current.filter((row) => row.id !== line.id);
        const existing = current.find((row) => row.id === line.id) ?? { id: line.id };
        return [...rest, { ...existing, ...patch }];
      });
    }
    setPkg((current) => ({
      ...current,
      lines: current.lines.map((row) => {
        if (row.id !== line.id) return row;
        const productId = patch.productId === undefined ? row.productId : patch.productId;
        const choice = choices.find((item) => item.id === productId);
        return {
          ...row,
          quantity: patch.quantity ?? row.quantity,
          notes: patch.notes ?? row.notes,
          productId: productId ?? null,
          name: choice?.name ?? row.name,
          pullNote: productId == null ? row.pullNote : false,
        };
      }),
    }));
  }

  function removeLine(line: CableLine) {
    if (customLines.some((row) => row.id === line.id)) {
      setCustomLines((current) => current.filter((row) => row.id !== line.id));
    } else {
      setOverrides((current) => [...current.filter((row) => row.id !== line.id), { id: line.id, removed: true }]);
    }
    setPkg((current) => ({ ...current, lines: current.lines.filter((row) => row.id !== line.id) }));
  }

  function addLine() {
    const choice = choices.find((item) => item.id === addSku);
    if (!choice) return;
    const custom: CustomLine = { id: `custom-${Date.now()}`, productId: choice.id, name: choice.name, quantity: 1, notes: "" };
    setCustomLines((current) => [...current, custom]);
    setPkg((current) => ({
      ...current,
      lines: [
        ...current.lines,
        {
          id: custom.id,
          productId: choice.id,
          name: choice.name,
          quantity: 1,
          base: 1,
          spare: 0,
          pullNote: false,
          category: "gear",
          why: "Added by hand.",
          notes: "",
          perRoom: 1,
          rooms: 1,
        },
      ],
    }));
  }

  return (
    <div className="cable-rooms">
      <section className="cable-panel">
        <h2>Room questions</h2>
        <p>
          {roomName}
          {copies > 1 ? ` ×${copies}` : ""}. Answers start from the gear on the order. Change anything that the room actually needs.
        </p>
        <div className="cable-grid">
          <label>
            Room size
            <select value={answers.tier} onChange={(event) => patchAnswer("tier", event.target.value as RoomAnswers["tier"])}>
              <option value="small">Small / breakout</option>
              <option value="large">Medium / large general session</option>
            </select>
          </label>
          <label>
            Video control
            <select value={answers.videoControl} onChange={(event) => patchAnswer("videoControl", event.target.value as RoomAnswers["videoControl"])}>
              <option value="foh">FOH tech table</option>
              <option value="boh">Backstage / BOH</option>
            </select>
          </label>
          <label>
            Cable wall
            <select value={answers.routingSide} onChange={(event) => patchAnswer("routingSide", event.target.value as RoomAnswers["routingSide"])}>
              <option value="left">Left wall</option>
              <option value="right">Right wall</option>
              <option value="back">Back wall</option>
            </select>
          </label>
          <label>
            Walkway crossings
            <input
              type="number"
              min={0}
              max={20}
              value={answers.walkwayCrossings}
              onChange={(event) => patchAnswer("walkwayCrossings", Math.max(0, Number(event.target.value) || 0))}
            />
          </label>
          <label>
            Power
            <select value={answers.powerSetup} onChange={(event) => patchAnswer("powerSetup", event.target.value as RoomAnswers["powerSetup"])}>
              <option value="distro">FOH 60A + backstage 100–200A distro</option>
              <option value="wall">Room wall outlets</option>
            </select>
          </label>
          <label className="cable-check">
            <input type="checkbox" checked={answers.heavyWalkway} onChange={(event) => patchAnswer("heavyWalkway", event.target.checked)} />
            Heavy walkway needs cable ramps
          </label>
          <label className="cable-check">
            <input type="checkbox" checked={answers.flownTruss} onChange={(event) => patchAnswer("flownTruss", event.target.checked)} />
            Truss is flying
          </label>
          <label className="cable-check">
            <input type="checkbox" checked={answers.useSdiSnake} onChange={(event) => patchAnswer("useSdiSnake", event.target.checked)} />
            Use 5-channel SDI snake (FDC owns 2)
          </label>
          <label className="cable-check">
            <input type="checkbox" checked={answers.includeFiber} onChange={(event) => patchAnswer("includeFiber", event.target.checked)} />
            Include fiber
          </label>
          <label className="cable-field">
            Room notes
            <textarea value={answers.notes} onChange={(event) => patchAnswer("notes", event.target.value)} />
          </label>
          <label className="cable-field">
            Room diagram link
            <input value={answers.diagramUrl} onChange={(event) => patchAnswer("diagramUrl", event.target.value)} placeholder="https://" />
          </label>
        </div>
        {answers.videoControl === "boh" ? <p className="cable-why">Backstage video needs a stagebox and Clear-Com. Those show up as pull notes if they are not already on the gear list.</p> : null}
        <div className="cable-actions no-print" style={{ marginTop: 12 }}>
          <button className="primary" type="button" onClick={() => void recalculate()} disabled={busy}>
            Update package
          </button>
          <button className="ghost" type="button" onClick={() => void save()} disabled={busy}>
            Save draft
          </button>
          <Link className="ghost" href={`/cables/${encodeURIComponent(orderId)}/${encodeURIComponent(roomId)}/print`}>
            Print / PDF
          </Link>
        </div>
        {status ? <p className="cable-why">{status}</p> : null}
      </section>

      <section className="cable-panel">
        <h2>Gear in this room</h2>
        <ul>
          {gearSummary.map(([name, quantity]) => (
            <li key={name}>
              {quantity} × {name}
            </li>
          ))}
        </ul>
        {flowed.length > 0 ? (
          <div>
            <p className="cable-note">Quote-only flowed gear is not counted for cables.</p>
            <ul>
              {flowed.map((line, index) => (
                <li key={`${line.productId}-${index}`}>
                  {line.quantity} × {line.name}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {pkg.flags.length > 0 ? (
          <ul className="cable-flags">
            {pkg.flags.map((flag) => (
              <li key={flag}>{flag}</li>
            ))}
          </ul>
        ) : null}
        {answers.notes ? <p>{answers.notes}</p> : null}
        {answers.diagramUrl ? (
          <p>
            Diagram: <a href={answers.diagramUrl}>{answers.diagramUrl}</a>
          </p>
        ) : null}
      </section>

      <section className="cable-panel">
        <h2>Signal flow</h2>
        <WiringBoard pkg={pkg} meta={diagramMeta} />
      </section>

      <section className="cable-panel">
        <h2>Cable pull sheet</h2>
        <p>{copies > 1 ? `Quantities below are the total to pull for ${copies} identical rooms.` : "Quantities include the spare rule for this room."}</p>
        <div style={{ overflowX: "auto" }}>
          <table className="cable-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>SKU</th>
                <th>Qty</th>
                <th>Base + spare</th>
                <th>Why</th>
                <th className="no-print"> </th>
              </tr>
            </thead>
            <tbody>
              {pkg.lines.map((line) => (
                <tr key={line.id}>
                  <td data-label="Item">
                    {line.pullNote ? <span className="cable-note">Pull note · </span> : null}
                    {line.pullNote ? (
                      line.name
                    ) : (
                      <select
                        value={line.productId ?? ""}
                        onChange={(event) => editLine(line, { productId: Number(event.target.value) })}
                      >
                        {choices.map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {choice.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      value={line.notes}
                      placeholder="Notes"
                      onChange={(event) => editLine(line, { notes: event.target.value })}
                    />
                  </td>
                  <td data-label="SKU">{line.productId ?? "—"}</td>
                  <td data-label="Qty">
                    <input
                      type="number"
                      min={0}
                      value={line.quantity}
                      onChange={(event) => editLine(line, { quantity: Math.max(0, Number(event.target.value) || 0) })}
                    />
                  </td>
                  <td data-label="Base + spare">
                    {line.base} + {line.spare}
                    {copies > 1 ? ` × ${copies}` : ""}
                  </td>
                  <td className="cable-why" data-label="Why">{line.why}</td>
                  <td className="no-print" data-label="Remove">
                    <button className="ghost" type="button" onClick={() => removeLine(line)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="cable-actions no-print" style={{ marginTop: 12 }}>
          <select value={addSku} onChange={(event) => setAddSku(Number(event.target.value))}>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </select>
          <button className="ghost" type="button" onClick={addLine}>
            Add line
          </button>
        </div>
      </section>

      <section className="cable-panel">
        <h2>Lasso preview</h2>
        <p>
          Cable lines would go on the order as internal $0 pull-sheet items. Live writes stay off unless the cable-package write flag is turned on.
          {locked ? " This order total is locked, so a push will be refused." : ""}
        </p>
        <div className="cable-actions no-print">
          <button className="primary" type="button" onClick={() => void dryRun(false)} disabled={busy}>
            Dry-run preview
          </button>
          <button className="ghost" type="button" onClick={() => void dryRun(true)} disabled={busy || locked}>
            {pushing ? "Pushing…" : "Push to Lasso"}
          </button>
        </div>
        {status ? <p className="cable-why">{status}</p> : null}
        {pushOutcome ? (
          <div className="cable-push-result">
            <p>
              Added {pushOutcome.added.length}. Already on the order: {pushOutcome.alreadyThere.length}. Failed: {pushOutcome.failed.length}.
              {pushOutcome.rolledBack ? " Lines added in that push were removed." : ""}
            </p>
            {pushOutcome.added.length > 0 ? (
              <div>
                <p className="cable-why">Added</p>
                <ul>
                  {pushOutcome.added.map((line) => (
                    <li key={`added-${line.lineId ?? line.productId}-${line.name}`}>
                      {line.quantity} × {line.name}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {pushOutcome.alreadyThere.length > 0 ? (
              <div>
                <p className="cable-why">Already there</p>
                <ul>
                  {pushOutcome.alreadyThere.map((line) => (
                    <li key={`there-${line.lineId ?? line.productId}-${line.name}`}>
                      {line.quantity} × {line.name}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {pushOutcome.failed.length > 0 ? (
              <div>
                <p className="cable-why">Failed</p>
                <ul>
                  {pushOutcome.failed.map((line) => (
                    <li key={`failed-${line.productId}-${line.name}`}>
                      {line.name}: {line.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        {preview ? (
          <div>
            <p>
              Group: {preview.groupName}. {preview.writesEnabled ? "Writes are enabled." : "Writes are off, so this is a dry run."}
              {preview.refused ? ` ${preview.refused}` : ""}
            </p>
            <table className="cable-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Qty</th>
                  <th>POST</th>
                  <th>PATCH</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map((line) => (
                  <tr key={`${line.productId}-${line.name}`}>
                    <td data-label="Product">
                      {line.name} ({line.productId})
                    </td>
                    <td data-label="Qty">{line.quantity}</td>
                    <td data-label="POST">
                      <code>{JSON.stringify(line.post)}</code>
                    </td>
                    <td data-label="PATCH">
                      <code>{JSON.stringify(line.patch)}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </div>
  );
}
