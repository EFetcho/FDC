"use client";

import { useMemo, useState } from "react";
import Badge from "./Badge";
import { formatDayLabel } from "../../lib/time";
import { FOLLOW_UP_PRESETS, followUpStatus, presetDate } from "../../lib/crm/status";
import type { Stage, TeamMember } from "../../lib/crm/types";

export type FollowUpValue = {
  followUpDate: string | null;
  followUpNote: string;
  followUpAssigneeEmail: string | null;
};

export default function FollowUpForm({
  today,
  team,
  stage,
  lastActivityAt,
  followUpDate,
  followUpNote,
  followUpAssigneeEmail,
  ownerEmail,
  busy,
  onSave,
  onRebook,
}: {
  today: string;
  team: TeamMember[];
  stage: Stage;
  lastActivityAt: string;
  followUpDate?: string;
  followUpNote?: string;
  followUpAssigneeEmail?: string;
  ownerEmail: string;
  busy?: boolean;
  onSave: (value: FollowUpValue) => Promise<void>;
  onRebook?: (months: 9 | 10) => Promise<void>;
}) {
  const [date, setDate] = useState(followUpDate ?? "");
  const [note, setNote] = useState(followUpNote ?? "");
  const [assignee, setAssignee] = useState(followUpAssigneeEmail || ownerEmail);
  const preview = useMemo(
    () => followUpStatus({ stage, followUpDate: date || undefined, lastActivityAt }, today),
    [stage, date, lastActivityAt, today],
  );
  const activePreset = FOLLOW_UP_PRESETS.find((preset) => presetDate(today, preset.id) === date)?.id;

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          followUpDate: date || null,
          followUpNote: note,
          followUpAssigneeEmail: assignee || null,
        });
      }}
    >
      <div className="preset-row" role="group" aria-label="Follow-up presets">
        {FOLLOW_UP_PRESETS.map((preset) => (
          <button
            key={preset.id}
            className="preset"
            type="button"
            aria-pressed={activePreset === preset.id}
            onClick={() => setDate(presetDate(today, preset.id))}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Custom date</span>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="field">
        <span>Reminder note</span>
        <input value={note} maxLength={400} onChange={(event) => setNote(event.target.value)} placeholder="What should happen on that day?" />
      </label>
      <label className="field">
        <span>Assigned sales contact</span>
        <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
          {team.map((person) => (
            <option key={person.email} value={person.email}>
              {person.name}
            </option>
          ))}
        </select>
      </label>
      <div className="preview-line">
        <Badge status={preview} />
        <strong>{date ? formatDayLabel(date, today) : "No date selected"}</strong>
      </div>
      {stage === "Won" && onRebook ? (
        <div className="inline-actions">
          <button className="primary solid" type="button" disabled={busy} onClick={() => void onRebook(9)}>
            Rebook in 9 mo
          </button>
          <button className="primary solid" type="button" disabled={busy} onClick={() => void onRebook(10)}>
            Rebook in 10 mo
          </button>
        </div>
      ) : null}
      <div className="inline-actions">
        <button className="primary solid" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save reminder"}
        </button>
        <button
          className="text-action"
          type="button"
          disabled={busy}
          onClick={() => {
            setDate("");
            void onSave({ followUpDate: null, followUpNote: note, followUpAssigneeEmail: assignee || null });
          }}
        >
          Clear
        </button>
      </div>
    </form>
  );
}
