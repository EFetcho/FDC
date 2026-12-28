import { CABLE_COLORS, CABLE_LABELS, type WiringSheet } from "../../lib/cable-package/wiring";
import { layoutSheet } from "../../lib/cable-package/wiring-layout";

export type TitleMeta = {
  project: string;
  room: string;
  venue: string;
  eventDate: string;
  generatedDate: string;
  page: string;
};

function pointsAttr(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x},${point.y}`).join(" ");
}

function modelLines(model: string): string[] {
  const text = model.trim();
  if (text.length <= 32) return [text];
  const cut = text.lastIndexOf(" ", 32);
  const first = text.slice(0, cut > 12 ? cut : 32);
  return [first, text.slice(first.length).trim().slice(0, 32)];
}

export default function SignalDiagram({ sheet, meta }: { sheet: WiringSheet; meta: TitleMeta }) {
  const layout = layoutSheet(sheet);
  const railX = layout.width - 410;
  const patchTop = 168;
  const rowH = 18;
  const patchRows = Math.min(Math.max(sheet.patch.length, 1), 16);
  const titleTop = Math.max(layout.height, patchTop + 58 + patchRows * rowH + 18);
  const canvasHeight = titleTop + 156;

  return (
    <svg
      className="cable-diagram"
      viewBox={`0 0 ${layout.width} ${canvasHeight}`}
      role="img"
      aria-label={`${sheet.subject} for ${meta.room}`}
    >
      <rect x="0" y="0" width={layout.width} height={canvasHeight} fill="#ffffff" />
      <text x="28" y="32" fill="#142033" fontSize="18" fontWeight="700">
        {sheet.subject}
      </text>
      <text x="28" y="52" fill="#4e5d70" fontSize="12">
        {meta.room} · {sheet.note}
      </text>

      {layout.links.map((item) => (
        <polyline
          key={item.id}
          points={pointsAttr(item.points)}
          fill="none"
          stroke={CABLE_COLORS[item.kind]}
          strokeWidth="1.6"
        />
      ))}

      {layout.devices.map((device) => (
        <g key={device.id}>
          <rect x={device.x} y={device.y} width={device.width} height={device.height} fill="#ffffff" stroke="#1e293b" strokeWidth="1.2" />
          <text x={device.x + 8} y={device.y + 18} fill="#0e2a5e" fontSize="13" fontWeight="700">
            {device.title}
          </text>
          {modelLines(device.model).map((line, index) => (
            <text key={`${device.id}-model-${index}`} x={device.x + 8} y={device.y + 34 + index * 13} fill="#334155" fontSize="10">
              {line}
            </text>
          ))}
          {device.placedPorts.map((port) => (
            <g key={port.id}>
              <circle cx={port.x} cy={port.y} r="2.4" fill="#0f172a" />
              <text
                x={port.side === "in" ? port.x + 6 : port.x - 6}
                y={port.y + 3}
                fill="#334155"
                fontSize="9"
                textAnchor={port.side === "in" ? "start" : "end"}
              >
                {port.label}
              </text>
            </g>
          ))}
        </g>
      ))}

      <g>
        <rect x={railX} y="24" width="390" height={36 + Math.max(sheet.cableKinds.length, 1) * 22} fill="#ffffff" stroke="#1e293b" />
        <text x={railX + 195} y="46" fill="#142033" fontSize="13" fontWeight="700" textAnchor="middle">
          Cable Key
        </text>
        {sheet.cableKinds.map((kind, index) => (
          <g key={kind}>
            <text x={railX + 16} y={72 + index * 22} fill="#142033" fontSize="12">
              {CABLE_LABELS[kind]}
            </text>
            <rect x={railX + 220} y={62 + index * 22} width="148" height="10" fill={CABLE_COLORS[kind]} />
          </g>
        ))}
      </g>

      <g>
        <rect x={railX} y={patchTop} width="390" height="28" fill="#166534" />
        <text x={railX + 8} y={patchTop + 18} fill="#ffffff" fontSize="11" fontWeight="700">
          {sheet.patchModel.slice(0, 52)}
        </text>
        {[
          ["Input", 8],
          ["Source", 52],
          ["Output", 150],
          ["Destination", 210],
          ["Type", 320],
        ].map(([label, x]) => (
          <text key={String(label)} x={railX + Number(x)} y={patchTop + 44} fill="#142033" fontSize="9" fontWeight="700">
            {label}
          </text>
        ))}
        {sheet.patch.slice(0, 16).map((row, index) => {
          const y = patchTop + 52 + index * rowH;
          const fill = row.band === "input" ? "#ffedd5" : row.band === "multiview" ? "#dbeafe" : "#dcfce7";
          return (
            <g key={`patch-${index}`}>
              <rect x={railX} y={y} width="390" height={rowH} fill={fill} />
              <text x={railX + 8} y={y + 13} fill="#142033" fontSize="9">
                {row.input}
              </text>
              <text x={railX + 52} y={y + 13} fill="#142033" fontSize="9">
                {row.source.slice(0, 14)}
              </text>
              <text x={railX + 150} y={y + 13} fill="#142033" fontSize="9">
                {row.output}
              </text>
              <text x={railX + 210} y={y + 13} fill="#142033" fontSize="9">
                {row.destination.slice(0, 16)}
              </text>
              <text x={railX + 320} y={y + 13} fill="#142033" fontSize="9">
                {row.destinationType}
              </text>
            </g>
          );
        })}
      </g>

      <g>
        <rect x={railX} y={titleTop} width="390" height="148" fill="#ffffff" stroke="#1e293b" />
        <text x={railX + 10} y={titleTop + 18} fill="#0e2a5e" fontSize="11" fontWeight="700">
          FDC Event Technology
        </text>
        <text x={railX + 10} y={titleTop + 36} fill="#142033" fontSize="9">
          Project: {meta.project.slice(0, 48)}
        </text>
        <text x={railX + 10} y={titleTop + 52} fill="#142033" fontSize="9">
          Subject: {sheet.subject}
        </text>
        <text x={railX + 10} y={titleTop + 68} fill="#142033" fontSize="9">
          Room: {meta.room.slice(0, 48)}
        </text>
        <text x={railX + 10} y={titleTop + 84} fill="#142033" fontSize="9">
          Venue: {(meta.venue || "Venue not listed").slice(0, 46)}
        </text>
        <text x={railX + 10} y={titleTop + 100} fill="#142033" fontSize="9">
          Event Date: {meta.eventDate || "Date not set"}
        </text>
        <text x={railX + 10} y={titleTop + 116} fill="#142033" fontSize="9">
          Date: {meta.generatedDate}
        </text>
        <text x={railX + 10} y={titleTop + 132} fill="#142033" fontSize="9">
          Company: FDC Event Technology · Page {meta.page}
        </text>
      </g>
    </svg>
  );
}
