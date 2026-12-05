import type { FinanceBucket, Grain } from "../../lib/finance/rollup";
import { UNASSIGNED } from "../../lib/finance/types";

const DIVISION_CLASS: Record<string, string> = {
  "FDC Emergency Services": "finance-es",
  "FDC Emergency Vinyl Co": "finance-vinyl",
  "FDC Event Technology": "finance-av",
  [UNASSIGNED]: "finance-unassigned",
};

const COMPANY_SERIES = [
  { key: "income" as const, label: "Income", className: "finance-income" },
  { key: "expenses" as const, label: "Expenses", className: "finance-expenses" },
  { key: "netIncome" as const, label: "Net income", className: "finance-net" },
];

function tickLabel(bucket: FinanceBucket, grain: Grain): string {
  if (grain === "year") return bucket.label;
  return bucket.label.split(" ")[0] ?? bucket.label;
}

function Legend({ items }: { items: { label: string; className: string }[] }) {
  return (
    <div className="chart-legend">
      {items.map((item) => (
        <span key={item.label}>
          <i className={`swatch ${item.className}`} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

export function DivisionChart({ buckets, order, focusKey, grain }: { buckets: FinanceBucket[]; order: string[]; focusKey: string; grain: Grain }) {
  if (buckets.length === 0) return <p className="empty">No periods in this range.</p>;
  const totals = buckets.map((bucket) => order.reduce((sum, name) => sum + Math.max(0, bucket.divisions[name]?.revenue ?? 0), 0));
  const max = Math.max(1, ...totals);
  const group = grain === "year" ? 84 : 56;
  const width = Math.max(280, buckets.length * group + 24);
  const chartH = 124;
  const base = 142;
  const period = grain === "month" ? "month" : grain === "quarter" ? "quarter" : "year";
  return (
    <>
      <Legend items={order.map((name) => ({ label: name, className: DIVISION_CLASS[name] ?? "finance-unassigned" }))} />
      <div className="chart-scroll">
        <svg viewBox={`0 0 ${width} 176`} style={{ minWidth: width }} role="img" aria-label={`Revenue by division, one stacked bar per ${period}. The table below has the figures.`}>
          {buckets.map((bucket, index) => {
            const x = 14 + index * group;
            const barX = x + (group - 36) / 2;
            let cursor = base;
            const segments = order.map((name) => {
              const value = bucket.divisions[name]?.revenue ?? 0;
              const height = value > 0 ? (value / max) * chartH : 0;
              cursor -= height;
              return { name, y: cursor, height };
            });
            return (
              <g key={bucket.key}>
                {segments.map((segment) =>
                  segment.height > 0 ? (
                    <rect key={segment.name} className={DIVISION_CLASS[segment.name] ?? "finance-unassigned"} x={barX} y={segment.y} width={36} height={segment.height} rx={2} />
                  ) : null,
                )}
                {bucket.key === focusKey ? <line className="focus-mark" x1={barX} x2={barX + 36} y1={base + 5} y2={base + 5} /> : null}
                <text x={barX + 18} y={168} textAnchor="middle" fill="currentColor" fontSize="11">
                  {tickLabel(bucket, grain)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
}

export function CompanyChart({ buckets, focusKey, grain }: { buckets: FinanceBucket[]; focusKey: string; grain: Grain }) {
  if (buckets.length === 0) return <p className="empty">No periods in this range.</p>;
  const values = buckets.flatMap((bucket) => COMPANY_SERIES.map((series) => bucket.company[series.key]));
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = Math.max(1, max - min);
  const top = 16;
  const chartH = 124;
  const yOf = (value: number) => top + ((max - value) / span) * chartH;
  const zero = yOf(0);
  const group = grain === "year" ? 96 : 64;
  const width = Math.max(280, buckets.length * group + 24);
  const period = grain === "month" ? "month" : grain === "quarter" ? "quarter" : "year";
  return (
    <>
      <Legend items={COMPANY_SERIES.map((series) => ({ label: series.label, className: series.className }))} />
      <div className="chart-scroll">
        <svg viewBox={`0 0 ${width} 176`} style={{ minWidth: width }} role="img" aria-label={`Company income, expenses, and net income by ${period}. The table below has the figures.`}>
          {min < 0 ? <line className="zero-line" x1={8} x2={width - 8} y1={zero} y2={zero} /> : null}
          {buckets.map((bucket, index) => {
            const x = 14 + index * group;
            return (
              <g key={bucket.key}>
                {COMPANY_SERIES.map((series, seriesIndex) => {
                  const value = bucket.company[series.key];
                  const y = Math.min(zero, yOf(value));
                  const height = Math.abs(yOf(value) - zero);
                  return height > 0 ? (
                    <rect key={series.key} className={series.className} x={x + seriesIndex * 16} y={y} width={14} height={Math.max(height, 1)} rx={2} />
                  ) : null;
                })}
                {bucket.key === focusKey ? <line className="focus-mark" x1={x} x2={x + 46} y1={158} y2={158} /> : null}
                <text x={x + 22} y={168} textAnchor="middle" fill="currentColor" fontSize="11">
                  {tickLabel(bucket, grain)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
}
