"use client";

import { formatMoney } from "../../lib/crm/format";
import {
  CATEGORY_LABELS,
  ESTIMATE_TAG,
  expenseWho,
  sourceLabel,
  type ProjectPlRecord,
} from "../../lib/crm/pl";

export default function ProjectPlCharges({
  state,
}: {
  state:
    | { status: "loading" }
    | { status: "empty" }
    | { status: "error"; message: string }
    | { status: "ready"; record: ProjectPlRecord };
}) {
  if (state.status === "loading") return <p className="quiet">Loading charges…</p>;
  if (state.status === "error") return <p className="error">{state.message}</p>;
  if (state.status === "empty") return <p className="quiet">No itemized charges for this project yet.</p>;

  const { record } = state;
  const lines = record.expenses.slice().sort((a, b) => a.date.localeCompare(b.date) || expenseWho(a).localeCompare(expenseWho(b)));

  return (
    <div className="pl-charges">
      {lines.length === 0 ? <p className="quiet">No itemized charges for this project yet.</p> : (
        <div className="table-wrap">
          <table className="crm-table pl-charge-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Vendor / person</th>
                <th>Category</th>
                <th>Source</th>
                <th>Amount</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => (
                <tr key={`${line.date}-${line.ref}-${index}`}>
                  <td data-label="Date">{line.date}</td>
                  <td data-label="Vendor / person">{expenseWho(line)}</td>
                  <td data-label="Category">{CATEGORY_LABELS[line.category]}</td>
                  <td data-label="Source">{sourceLabel(line.source)}</td>
                  <td data-label="Amount">
                    {formatMoney(line.amount)}
                    {line.estimated ? <span className="pl-est">{ESTIMATE_TAG}</span> : null}
                  </td>
                  <td data-label="Notes">{line.notes || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {record.notes.length > 0 ? (
        <ul className="pl-notes">
          {record.notes.map((note, index) => (
            <li key={`${index}-${note}`}>{note}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
