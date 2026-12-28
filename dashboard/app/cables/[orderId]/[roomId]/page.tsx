import Link from "next/link";
import { notFound } from "next/navigation";
import RoomPlanner from "../../../../components/cables/RoomPlanner";
import { catalogChoices } from "../../../../lib/cable-package/catalog";
import { requireCablesPage } from "../../../../lib/cable-package/guard";
import { readShowPlan } from "../../../../lib/cable-package/plan-store";
import { loadShowDetail, roomById } from "../../../../lib/cable-package/shows";

export const dynamic = "force-dynamic";

export default async function CableRoomPage({ params }: { params: Promise<{ orderId: string; roomId: string }> }) {
  await requireCablesPage();
  const { orderId, roomId } = await params;
  const detail = await loadShowDetail(orderId);
  const view = roomById(detail, roomId);
  if (!view) notFound();
  const choices = catalogChoices().map((item) => ({ id: item.id, name: item.name }));
  const saved = (await readShowPlan(orderId)).rooms[roomId];

  return (
    <div className="shell cable-shell">
      <header className="cable-top">
        <div>
          <p className="eyebrow">{detail.show.eventName}</p>
          <h1>
            {view.room.name}
            {view.room.copies > 1 ? ` ×${view.room.copies}` : ""}
          </h1>
          <p>{view.room.dimensions.raw ?? "Room dimensions were not in the Lasso group name."}</p>
        </div>
        <div className="cable-actions no-print">
          <Link className="ghost" href={`/cables/${encodeURIComponent(orderId)}`}>
            Rooms
          </Link>
          <Link className="ghost" href={`/cables/${encodeURIComponent(orderId)}/${encodeURIComponent(roomId)}/print`}>
            Print / PDF
          </Link>
        </div>
      </header>
      <RoomPlanner
        orderId={orderId}
        roomId={roomId}
        roomName={view.room.name}
        copies={view.room.copies}
        gear={view.room.gear}
        flowed={view.room.flowed}
        initialAnswers={view.answers}
        initialPackage={view.pkg}
        initialOverrides={saved?.overrides ?? []}
        initialCustomLines={saved?.customLines ?? []}
        choices={choices}
        locked={detail.show.locked}
        diagramMeta={{
          project: detail.show.eventName,
          room: view.room.copies > 1 ? `${view.room.name} x${view.room.copies}` : view.room.name,
          venue: detail.show.venue,
          eventDate: detail.show.dateBegin || detail.show.leavesAt.slice(0, 10),
          generatedDate: new Date().toISOString().slice(0, 10),
        }}
      />
    </div>
  );
}
