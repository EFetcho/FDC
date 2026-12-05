"use client";

import { useMemo, useState } from "react";
import { formatMoney } from "../../lib/crm/format";
import { buildFinanceView, formatAsOf, grossMargin, type FinanceBucket, type Grain } from "../../lib/finance/rollup";
import type { FinanceSnapshot } from "../../lib/finance/types";
import { CompanyChart, DivisionChart } from "./Charts";

type Load =
  | { status: "ready"; snapshot: FinanceSnapshot; sample: boolean }
  | { status: "empty" }
  | { status: "error"; message: string };

const GRAINS: { id: Grain; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
  { id: "year", label: "Year / YTD" },
];

const MONTH_OPTIONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function percent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

function points(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const body = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${value > 0 ? "+" : ""}${body} pts`;
}

function Money({ value }: { value: number | null | undefined }) {
  if (value == null) return <>—</>;
  return <span className={value < 0 ? "neg" : undefined}>{formatMoney(value)}</span>;
}

function MoneyCompare({
  current,
  prior,
  field,
}: {
  current: number;
  prior: FinanceBucket | null;
  field: "income" | "grossProfit" | "netIncome";
}) {
  if (!prior) return null;
  const previous = prior.company[field];
  const amount = current - previous;
  const pct = previous === 0 ? null : ((current - previous) / Math.abs(previous)) * 100;
  return (
    <span className={amount < 0 ? "neg" : undefined}>
      {amount > 0 ? "+" : ""}
      {formatMoney(amount)}
      {pct == null ? "" : ` (${amount > 0 ? "+" : ""}${percent(pct)})`} vs {prior.label}
    </span>
  );
}

export default function Financials({ loaded }: { loaded: Load }) {
  const [grain, setGrain] = useState<Grain>("month");
  const [year, setYear] = useState<number | undefined>(undefined);
  const [month, setMonth] = useState<number | undefined>(undefined);
  const [quarter, setQuarter] = useState<number | undefined>(undefined);

  const view = useMemo(() => {
    if (loaded.status !== "ready") return null;
    return buildFinanceView(loaded.snapshot, { grain, year, month, quarter });
  }, [loaded, grain, year, month, quarter]);

  if (loaded.status === "error") {
    return (
      <section className="card">
        <header>
          <h2>Financials are unavailable</h2>
          <p>{loaded.message}</p>
        </header>
      </section>
    );
  }

  if (loaded.status === "empty" || !view) {
    return (
      <section className="card">
        <header>
          <h2>No financial snapshot yet</h2>
          <p>Company and division numbers will show here after the finance job posts a snapshot.</p>
        </header>
      </section>
    );
  }

  const { snapshot, sample } = loaded;
  const focus = view.focus;
  const margin = grossMargin(focus.company);
  const priorMargin = view.prior ? grossMargin(view.prior.company) : null;
  const priorYearMargin = view.priorYear ? grossMargin(view.priorYear.company) : null;
  const periodName = view.grain === "month" ? "month" : view.grain === "quarter" ? "quarter" : "year";

  return (
    <div className="directory finance">
      {sample ? (
        <p className="warn">
          <strong>Sample snapshot.</strong> This is the checked-in example, not the company books. A posted snapshot replaces it.
        </p>
      ) : null}
      <div className="crm-tools finance-tools">
        <div className="filter-group" role="group" aria-label="Period">
          {GRAINS.map((item) => (
            <button key={item.id} type="button" className="pill" aria-pressed={view.grain === item.id} onClick={() => setGrain(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="finance-picks">
          <label>
            Year
            <select className="finance-select" value={view.year} onChange={(event) => setYear(Number(event.target.value))}>
              {view.years.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          {view.grain === "month" ? (
            <label>
              Month
              <select className="finance-select" value={view.month} onChange={(event) => setMonth(Number(event.target.value))}>
                {view.monthsInYear.map((item) => (
                  <option key={item} value={item}>
                    {MONTH_OPTIONS[item - 1]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {view.grain === "quarter" ? (
            <label>
              Quarter
              <select className="finance-select" value={view.quarter} onChange={(event) => setQuarter(Number(event.target.value))}>
                {view.quartersInYear.map((item) => (
                  <option key={item} value={item}>
                    Q{item}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>
      <p className="quiet finance-asof">
        Showing {focus.label}. Data as of {formatAsOf(snapshot.generatedAt)} · {snapshot.currency}
        {sample ? " · Sample" : ` · ${snapshot.source}`}
      </p>

      <nav className="stats finance-stats" aria-label="Summary">
        <div className="stat">
          <b>{formatMoney(focus.company.income)}</b>
          <span>Revenue</span>
          <small>
            <MoneyCompare current={focus.company.income} prior={view.prior} field="income" />
            <MoneyCompare current={focus.company.income} prior={view.priorYear} field="income" />
          </small>
        </div>
        <div className="stat">
          <b className={focus.company.grossProfit < 0 ? "hot" : undefined}>{formatMoney(focus.company.grossProfit)}</b>
          <span>Gross profit</span>
          <small>
            <MoneyCompare current={focus.company.grossProfit} prior={view.prior} field="grossProfit" />
            <MoneyCompare current={focus.company.grossProfit} prior={view.priorYear} field="grossProfit" />
          </small>
        </div>
        <div className="stat">
          <b className={margin != null && margin < 0 ? "hot" : undefined}>{margin == null ? "—" : percent(margin)}</b>
          <span>Gross margin</span>
          <small>
            {margin != null && priorMargin != null && view.prior ? (
              <span className={margin - priorMargin < 0 ? "neg" : undefined}>
                {points(margin - priorMargin)} vs {view.prior.label}
              </span>
            ) : null}
            {margin != null && priorYearMargin != null && view.priorYear ? (
              <span className={margin - priorYearMargin < 0 ? "neg" : undefined}>
                {points(margin - priorYearMargin)} vs {view.priorYear.label}
              </span>
            ) : null}
          </small>
        </div>
        <div className="stat">
          <b className={focus.company.netIncome < 0 ? "hot" : undefined}>{formatMoney(focus.company.netIncome)}</b>
          <span>Net income</span>
          <small>
            <MoneyCompare current={focus.company.netIncome} prior={view.prior} field="netIncome" />
            <MoneyCompare current={focus.company.netIncome} prior={view.priorYear} field="netIncome" />
          </small>
        </div>
      </nav>

      <section className="card">
        <header>
          <h2>Revenue by division</h2>
          <p>Stacked bars for each {periodName}. Company total stays in the summary and the table, because it comes from the company books.</p>
        </header>
        <DivisionChart buckets={view.series} order={view.divisionOrder} focusKey={focus.key} grain={view.grain} />
      </section>

      <section className="card">
        <header>
          <h2>Income, expenses, and net income</h2>
          <p>Company totals for each {periodName}. Expenses are operating expenses and do not include cost of goods.</p>
        </header>
        <CompanyChart buckets={view.series} focusKey={focus.key} grain={view.grain} />
      </section>

      <section className="card">
        <header>
          <h2>By period</h2>
          <p>The highlighted column is {focus.label}. Quarters and year-to-date add up the months in the snapshot.</p>
        </header>
        <div className="finance-table-wrap">
          <table className="finance-table">
            <thead>
              <tr>
                <th scope="col">Line</th>
                {view.series.map((bucket) => (
                  <th key={bucket.key} scope="col" className={bucket.key === focus.key ? "is-focus" : undefined}>
                    {bucket.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.divisionOrder.map((name) => {
                const showCosts = view.series.some((bucket) => bucket.divisions[name]?.hasCosts);
                return (
                  <DivisionRows key={name} name={name} buckets={view.series} focusKey={focus.key} showCosts={showCosts} />
                );
              })}
              <tr className="total">
                <th scope="row">Company total</th>
                {view.series.map((bucket) => (
                  <td key={bucket.key} className={bucket.key === focus.key ? "is-focus" : undefined}>
                    <Money value={bucket.company.income} />
                  </td>
                ))}
              </tr>
              <CompanyRow label="COGS" field="cogs" buckets={view.series} focusKey={focus.key} />
              <CompanyRow label="Gross profit" field="grossProfit" buckets={view.series} focusKey={focus.key} />
              <CompanyRow label="Expenses" field="expenses" buckets={view.series} focusKey={focus.key} />
              <CompanyRow label="Net income" field="netIncome" buckets={view.series} focusKey={focus.key} />
            </tbody>
          </table>
        </div>
        <p className="note">
          {!view.anyDivisionCosts
            ? "Division costs are not in this snapshot. QuickBooks does not tag costs by division yet, so these rows are revenue only."
            : "Division costs show only where QuickBooks tagged them. A dash means the cost was not tagged, not that it was zero."}
        </p>
        {view.revenueGap ? (
          <p className="note">Division revenue does not add up to company income for every period. Company total is the figure from the company books.</p>
        ) : null}
      </section>

      {snapshot.notes.length > 0 ? (
        <section className="card">
          <header>
            <h2>Notes</h2>
          </header>
          <ul className="finance-notes">
            {snapshot.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function DivisionRows({ name, buckets, focusKey, showCosts }: { name: string; buckets: FinanceBucket[]; focusKey: string; showCosts: boolean }) {
  return (
    <>
      <tr>
        <th scope="row">{name}</th>
        {buckets.map((bucket) => (
          <td key={bucket.key} className={bucket.key === focusKey ? "is-focus" : undefined}>
            <Money value={bucket.divisions[name]?.revenue ?? 0} />
          </td>
        ))}
      </tr>
      {showCosts ? (
        <>
          <CostRow name={name} label="COGS" field="cogs" buckets={buckets} focusKey={focusKey} />
          <CostRow name={name} label="Expenses" field="expenses" buckets={buckets} focusKey={focusKey} />
          <CostRow name={name} label="Net income" field="netIncome" buckets={buckets} focusKey={focusKey} />
        </>
      ) : null}
    </>
  );
}

function CostRow({
  name,
  label,
  field,
  buckets,
  focusKey,
}: {
  name: string;
  label: string;
  field: "cogs" | "expenses" | "netIncome";
  buckets: FinanceBucket[];
  focusKey: string;
}) {
  return (
    <tr className="sub">
      <th scope="row">{label}</th>
      {buckets.map((bucket) => (
        <td key={bucket.key} className={bucket.key === focusKey ? "is-focus" : undefined}>
          <Money value={bucket.divisions[name]?.[field]} />
        </td>
      ))}
    </tr>
  );
}

function CompanyRow({
  label,
  field,
  buckets,
  focusKey,
}: {
  label: string;
  field: "cogs" | "grossProfit" | "expenses" | "netIncome";
  buckets: FinanceBucket[];
  focusKey: string;
}) {
  return (
    <tr>
      <th scope="row">{label}</th>
      {buckets.map((bucket) => (
        <td key={bucket.key} className={bucket.key === focusKey ? "is-focus" : undefined}>
          <Money value={bucket.company[field]} />
        </td>
      ))}
    </tr>
  );
}
