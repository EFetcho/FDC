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
  const roomLabel = view.room.copies > 1 ? `${view.room.name} x${view.room.copies}` : view.room.name;
  const meta = {
    project: detail.show.eventName,
    room: roomLabel,
    venue: detail.show.venue,
    eventDate: detail.show.dateBegin || detail.show.leavesAt.slice(0, 10),
    generatedDate: new Date().toISOString().slice(0, 10),
  };
  let page = 1;

  return (
    <div className="shell cable-shell print-shell">
      <header className="cable-top no-print">
        <div>
          <p className="eyebrow">{detail.show.eventName}</p>
          <h1>{roomLabel}</h1>
          <p>Print uses one landscape page for video, one for audio when the room has audio, and one for the pull list.</p>
        </div>
        <div className="cable-actions">
          <PrintButton />
          <Link className="ghost" href={`/cables/${encodeURIComponent(orderId)}/${encodeURIComponent(roomId)}`}>
            Back to room
          </Link>
        </div>
      </header>

      {pkg.wiring.video ? (
        <section className="print-sheet">
          <SignalDiagram sheet={pkg.wiring.video} meta={{ ...meta, page: String(page++) }} />
        </section>
      ) : null}

      {pkg.wiring.audio ? (
        <section className="print-sheet">
          <SignalDiagram sheet={pkg.wiring.audio} meta={{ ...meta, page: String(page++) }} />
        </section>
      ) : null}

      <section className="print-sheet cable-panel">
        <h2>
          Cable Pull List · {roomLabel}
        </h2>
        <p>
          {meta.project} · {meta.venue || "Venue not listed"} · {meta.eventDate || "Date not set"} · Page {page}
        </p>
        {view.room.flowed.length > 0 ? (
          <p>Quote-only flowed gear is not counted in these quantities.</p>
        ) : null}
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
                <td data-label="SKU">{line.productId ?? "Pull note"}</td>
                <td data-label="Item">{line.name}</td>
                <td data-label="Qty">{line.quantity}</td>
                <td data-label="Base + spare">
                  {line.base} + {line.spare}
                  {line.rooms > 1 ? ` × ${line.rooms}` : ""}
                </td>
                <td data-label="Notes">
                  {line.notes ? `${line.notes} · ` : ""}
                  {line.why}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
