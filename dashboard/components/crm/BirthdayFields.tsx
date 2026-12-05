"use client";

import { useId } from "react";
import type { Birthday } from "../../lib/crm/types";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export default function BirthdayFields({ birthday }: { birthday?: Birthday | null }) {
  const labelId = useId();
  return (
    <div className="birthday-fields" role="group" aria-labelledby={labelId}>
      <p id={labelId} className="birthday-legend">Birthday</p>
      <p className="quiet">Optional. Month and day, and the year if you know it.</p>
      <div className="birthday-row">
        <label className="field">
          <span>Month</span>
          <select name="birthdayMonth" defaultValue={birthday?.month ? String(birthday.month) : ""}>
            <option value="">—</option>
            {MONTHS.map((label, index) => (
              <option key={label} value={index + 1}>{label}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Day</span>
          <select name="birthdayDay" defaultValue={birthday?.day ? String(birthday.day) : ""}>
            <option value="">—</option>
            {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
              <option key={day} value={day}>{day}</option>
            ))}
          </select>
        </label>
        <label className="field birthday-year">
          <span>Year</span>
          <input
            name="birthdayYear"
            inputMode="numeric"
            autoComplete="bday-year"
            placeholder="Optional"
            defaultValue={birthday?.year ?? ""}
            maxLength={4}
          />
        </label>
      </div>
    </div>
  );
}
