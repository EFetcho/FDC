import type { CablePackage } from "../../lib/cable-package/types";

export default function SignalDiagram({ pkg }: { pkg: CablePackage }) {
  const nodes = pkg.nodes;
  const positions: Record<string, { x: number; y: number }> = {
    foh: { x: 40, y: 70 },
    stage: { x: 520, y: 70 },
    boh: { x: 520, y: 250 },
    truss: { x: 280, y: 250 },
  };
  return (
    <svg className="cable-diagram" viewBox="0 0 760 430" role="img" aria-label={`Signal flow for ${pkg.roomName}`}>
      <text x="24" y="28" fill="currentColor" fontSize="16" fontWeight="700">
        {pkg.roomName}
        {pkg.copies > 1 ? `  ×${pkg.copies}` : ""}
      </text>
      <text x="24" y="48" fill="currentColor" fontSize="12">
        {pkg.dimensions.raw ? `${pkg.dimensions.raw} · ` : ""}
        Cables hug the {pkg.answers.routingSide} wall
      </text>
      {pkg.edges.map((edge, index) => {
        const from = positions[edge.from] ?? positions.foh;
        const to = positions[edge.to] ?? positions.stage;
        return (
          <line
            key={`${edge.from}-${edge.to}-${index}`}
            x1={from.x + 150}
            y1={from.y + 36}
            x2={to.x}
            y2={to.y + 20}
            stroke="#0e2a5e"
            strokeWidth="1.5"
          />
        );
      })}
      {pkg.edges.map((edge, index) => (
        <text key={`label-${index}`} x="24" y={168 + index * 16} fill="currentColor" fontSize="11">
          {edge.label}
        </text>
      ))}
      {nodes.map((node) => {
        const pos = positions[node.id] ?? { x: 40, y: 70 };
        return (
          <g key={node.id}>
            <rect x={pos.x} y={pos.y} width="180" height="64" rx="12" fill="#0e2a5e" />
            <text x={pos.x + 14} y={pos.y + 26} fill="#ffffff" fontSize="14" fontWeight="700">
              {node.label}
            </text>
            <text x={pos.x + 14} y={pos.y + 46} fill="#d5e0f2" fontSize="11">
              {node.detail}
            </text>
          </g>
        );
      })}
      <text x="24" y="410" fill="currentColor" fontSize="12">
        {pkg.powerSummary}
      </text>
    </svg>
  );
}
