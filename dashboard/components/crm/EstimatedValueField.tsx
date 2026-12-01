"use client";

import { ESTIMATED_VALUE_INPUT, estimatedValueIssue } from "../../lib/crm/money";

function syncValidity(input: HTMLInputElement): string | null {
  if (input.value.trim() === "") {
    input.setCustomValidity("");
    return null;
  }
  const issue = estimatedValueIssue(input.valueAsNumber);
  input.setCustomValidity(issue ?? "");
  return issue;
}

export default function EstimatedValueField({
  defaultValue,
  onIssue,
}: {
  defaultValue: number | string;
  onIssue?: (message: string) => void;
}) {
  return (
    <label className="field">
      <span>Estimated value</span>
      <input
        name="value"
        {...ESTIMATED_VALUE_INPUT}
        defaultValue={defaultValue}
        onInput={(event) => {
          syncValidity(event.currentTarget);
        }}
        onInvalid={(event) => {
          const issue = syncValidity(event.currentTarget);
          if (issue) onIssue?.(issue);
        }}
      />
    </label>
  );
}
