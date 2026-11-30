"use client";

import { useMemo, useState } from "react";
import { formatMoney } from "../../lib/crm/format";
import { REPORT_RANGES, buildReport, formatPct, type ReportRange } from "../../lib/crm/reports";
import type { Deal, TeamMember } from "../../lib/crm/types";

export default function Reports({ deals, team, today }: { deals: Deal[]; team: TeamMember[]; today: string }) {
  const [range, setRange] = useState<ReportRange>("ytd");
  const [owner, setOwner] = useState("");
  const report = useMemo(() => buildReport(deals, team, today, range, owner), [deals, team, today, range, owner]);
  const { kpis } = report;

  return (
    <div className="directory">
      <div className="crm-tools">
        <div className="filters">
          <div className="filter-group" role="group" aria-label="Timeframe">
            {REPORT_RANGES.map((item) => (
              <button key={item.id} type="button" className="pill" aria-pressed={range === item.id} onClick={() => setRange(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          <div className="filter-group" role="group" aria-label="Sales rep">
            <button type="button" className="pill" aria-pressed={owner === ""} onClick={() => setOwner("")}>All reps</button>
            {team.map((person) => (
              <button key={person.email} type="button" className="pill" aria-pressed={owner === person.email} onClick={() => setOwner(owner === person.email ? "" : person.email)}>
                {person.name.split(" ")[0]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <nav className="stats" aria-label="Report summary">
        <div className="stat">
          <b>{formatPct(kpis.winRate)}</b>
          <span>Win rate</span>
          <small>{kpis.wonCount} won · {kpis.lostCount} lost</small>
        </div>
        <div className="stat">
          <b className="gold">{formatPct(kpis.coverage)}</b>
          <span>Weighted vs pipeline</span>
          <small>{formatMoney(kpis.weighted)} of {formatMoney(kpis.openPipeline)}</small>
        </div>
        <div className="stat">
          <b>{kpis.avgDeal == null ? "—" : formatMoney(kpis.avgDeal)}</b>
          <span>Average deal size</span>
          <small>Won deals in this window</small>
        </div>
        <div className="stat">
          <b>{kpis.avgCycle == null ? "—" : Math.round(kpis.avgCycle)}</b>
          <span>Average sales cycle</span>
          <small>Days from lead to won</small>
        </div>
        <div className="stat">
          <b>{formatPct(kpis.repeatShare)}</b>
          <span>Repeat-client share</span>
          <small>{formatPct(kpis.repeatRevenueShare)} of won revenue</small>
        </div>
      </nav>

      <section className="card">
        <header>
          <h2>Pipeline and conversion</h2>
          <p>Deals sitting in each stage, their value, and how many of the deals that reached the previous stage also reached this one.</p>
        </header>
        <FunnelChart rows={report.funnel} />
      </section>

      <section className="card">
        <header>
          <h2>Revenue and forecast by month</h2>
          <p>Won revenue, weighted forecast, and open pipeline grouped by the month of the event.</p>
        </header>
        <div className="chart-legend">
          <span><i className="swatch chart-won" /> Won</span>
          <span><i className="swatch chart-weighted" /> Weighted</span>
          <span><i className="swatch chart-open" /> Open pipeline</span>
        </div>
        <MonthChart months={report.months} />
      </section>

      <div className="split">
        <section className="card">
          <header>
            <h2>Lead source</h2>
            <p>Share of leads, share of won revenue, and win rate.</p>
          </header>
          <SourceChart rows={report.sources} />
        </section>
        <section className="card">
          <header>
            <h2>Lost reasons</h2>
            <p>Share of lost deals in this window.</p>
          </header>
          <LostChart rows={report.lost} />
        </section>
      </div>

      <section className="card">
        <header>
          <h2>Win rate and pipeline by rep</h2>
          <p>Open pipeline beside revenue already won.</p>
        </header>
        <RepChart rows={report.reps} />
      </section>
    </div>
  );
}

function FunnelChart({ rows }: { rows: ReturnType<typeof buildReport>["funnel"] }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div className="hbar-list">
      {rows.map((row) => (
        <div key={row.stage} className="hbar">
          <div className="hbar-label">
            <strong>{row.stage}</strong>
            <span>{row.count} deal{row.count === 1 ? "" : "s"} · {formatMoney(row.value)}{row.conversion == null ? "" : ` · ${formatPct(row.conversion)} from previous`}</span>
          </div>
          <div className="hbar-track" aria-hidden="true">
            <div className="hbar-fill chart-open" style={{ width: `${(row.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function MonthChart({ months }: { months: ReturnType<typeof buildReport>["months"] }) {
  if (months.length === 0) return <p className="empty">No events in this window.</p>;
  const max = Math.max(1, ...months.flatMap((month) => [month.won, month.weighted, month.open]));
  const group = 78;
  const width = Math.max(320, months.length * group + 24);
  const base = 150;
  return (
    <div className="chart-scroll">
      <svg viewBox={`0 0 ${width} 190`} role="img" aria-label="Won revenue, weighted forecast, and open pipeline by event month">
        {months.map((month, index) => {
          const x = 16 + index * group;
          const height = (value: number) => (value / max) * 120;
          return (
            <g key={month.key}>
              <rect className="chart-won" x={x} y={base - height(month.won)} width={16} height={Math.max(height(month.won), month.won ? 2 : 0)} rx={3} />
              <rect className="chart-weighted" x={x + 20} y={base - height(month.weighted)} width={16} height={Math.max(height(month.weighted), month.weighted ? 2 : 0)} rx={3} />
              <rect className="chart-open" x={x + 40} y={base - height(month.open)} width={16} height={Math.max(height(month.open), month.open ? 2 : 0)} rx={3} />
              <text x={x + 28} y={172} textAnchor="middle" fill="currentColor" fontSize="11">{month.label.replace(" 20", " '")}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function SourceChart({ rows }: { rows: ReturnType<typeof buildReport>["sources"] }) {
  if (rows.length === 0) return <p className="empty">No leads in this window.</p>;
  return (
    <div className="hbar-list">
      {rows.map((row) => (
        <div key={row.source} className="hbar">
          <div className="hbar-label">
            <strong>{row.source}</strong>
            <span>{formatPct(row.leadPct)} of leads · {formatPct(row.wonRevenuePct)} of won revenue · {formatPct(row.winRate)} win rate</span>
          </div>
          <div className="hbar-track" aria-hidden="true">
            <div className="hbar-fill chart-weighted" style={{ width: `${row.winRate ?? 0}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function LostChart({ rows }: { rows: ReturnType<typeof buildReport>["lost"] }) {
  if (rows.length === 0) return <p className="empty">No lost deals in this window.</p>;
  return (
    <div className="hbar-list">
      {rows.map((row) => (
        <div key={row.reason} className="hbar">
          <div className="hbar-label">
            <strong>{row.reason}</strong>
            <span>{formatPct(row.pct)} · {row.count} deal{row.count === 1 ? "" : "s"} · {formatMoney(row.value)}</span>
          </div>
          <div className="hbar-track" aria-hidden="true">
            <div className="hbar-fill chart-lost" style={{ width: `${row.pct}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function RepChart({ rows }: { rows: ReturnType<typeof buildReport>["reps"] }) {
  if (rows.length === 0) return <p className="empty">No deals for that rep in this window.</p>;
  const max = Math.max(1, ...rows.map((row) => row.openValue + row.wonValue));
  return (
    <div className="hbar-list">
      {rows.map((row) => (
        <div key={row.email} className="hbar">
          <div className="hbar-label">
            <strong>{row.name}</strong>
            <span>{row.owned} deals · {formatPct(row.winRate)} won · {formatMoney(row.openValue)} open · {formatMoney(row.wonValue)} won</span>
          </div>
          <div className="hbar-track" aria-hidden="true">
            <div className="hbar-fill chart-won" style={{ width: `${(row.wonValue / max) * 100}%` }} />
            <div className="hbar-fill chart-open" style={{ width: `${(row.openValue / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
