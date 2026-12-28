import Link from "next/link";
import { notFound } from "next/navigation";
import PrintButton from "../../../../../components/cables/PrintButton";
import SignalDiagram from "../../../../../components/cables/SignalDiagram";
import { requireCablesPage } from "../../../../../lib/cable-package/guard";
import { loadShowDetail, roomById } from "../../../../../lib/cable-package/shows";

export const dynamic = "force-dynamic";

export default async function CablePrintPage({ params }: { params: Promise<{ orderId: string; roomId: string }> }) {
  await requireCablesPage();
  const { orderId, roomId } = await params;
  const detail = await loadShowDetail(orderId);
  const view = roomById(detail, roomId);
  if (!view) notFound();
  const pkg = view.pkg;

  return (
    <div className="shell cable-shell">
      <header className="cable-top">
        <div>
          <p className="eyebrow">{detail.show.eventName}</p>
          <h1>
            {view.room.name}
            {view.room.copies > 1 ? ` ×${view.room.copies}` : ""}
          </h1>
          <p>
            Cable pull sheet and signal flow
            {view.room.dimensions.raw ? ` · ${view.room.dimensions.raw}` : ""}
            {view.room.copies > 1 ? ` · pull ${view.room.copies} identical rooms` : ""}
          </p>
        </div>
        <div className="cable-actions no-print">
          <PrintButton />
          <Link className="ghost" href={`/cables/${encodeURIComponent(orderId)}/${encodeURIComponent(roomId)}`}>
            Back to room
          </Link>
        </div>
      </header>

      <section className="cable-panel">
        <SignalDiagram pkg={pkg} />
        <p>{pkg.powerSummary}</p>
        {view.answers.notes ? <p>{view.answers.notes}</p> : null}
        {view.answers.diagramUrl ? <p>Diagram reference: {view.answers.diagramUrl}</p> : null}
      </section>

      {view.room.flowed.length > 0 ? (
        <section className="cable-panel">
          <h2>Quote-only flowed gear</h2>
          <p>These lines are not counted in the cable quantities.</p>
          <ul>
            {view.room.flowed.map((line, index) => (
              <li key={`${line.productId}-${index}`}>
                {line.quantity} × {line.name}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="cable-panel">
        <h2>Cable pull sheet</h2>
        <table className="cable-table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Item</th>
              <th>Qty</th>
              <th>Base + spare</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {pkg.lines.map((line) => (
              <tr key={line.id}>
                <td>{line.productId ?? "Pull note"}</td>
                <td>{line.name}</td>
                <td>{line.quantity}</td>
                <td>
                  {line.base} + {line.spare}
                  {line.rooms > 1 ? ` × ${line.rooms}` : ""}
                </td>
                <td>
                  {line.notes ? `${line.notes} · ` : ""}
                  {line.why}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="no-print">Print, then choose Save as PDF to drop the sheet in the show folder.</p>
    </div>
  );
}
