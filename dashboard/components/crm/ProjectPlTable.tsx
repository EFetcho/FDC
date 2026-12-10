"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatMoney } from "../../lib/crm/format";
import { compareNumber, compareText, type SortDir, type SortState } from "../../lib/crm/sort";
import { MobileSort, SortableTh, type SortColumn } from "./SortHeader";
import {
  COSTS_UNTRACKED_WARNING,
  NET_AFTER_HOUSE_PENDING_LABEL,
  PAYROLL_PENDING_LABEL,
  PAYROLL_PENDING_NOTE,
  formatMarginPct,
  houseRollupDisplay,
  marginIsOverstated,
  marginPercent,
  payrollNetLabel,
  type CostCoverage,
  type PayrollKnown,
  type ProjectPlStatus,
  type RollupSlice,
  type RollupTotals,
} from "../../lib/crm/pl";
import PlStatus from "./PlStatus";

export type ProjectPlTableRow = {
  lassoEventId: string;
  eventName: string;
  lassoCode: string;
  client: string;
  startDate: string;
  dateLabel: string;
  revenue: number;
  directCosts: number;
  grossProfit: number;
  marginPct: number;
  netAfterPayroll: number | null;
  houseOverhead: number;
  netAfterHouse: number;
  netAfterHousePct: number;
  netAfterHouseBeforePayroll: boolean;
  costCoverage: CostCoverage;
  status: ProjectPlStatus;
  deals: { id: string; eventName: string }[];
};

const COLUMNS = [
  { key: "event", label: "Event" },
  { key: "client", label: "Client" },
  { key: "date", label: "Date", firstDir: "desc" },
  { key: "revenue", label: "Revenue", firstDir: "desc" },
  { key: "directCosts", label: "Direct costs", firstDir: "desc" },
  { key: "grossProfit", label: "Gross profit", firstDir: "desc" },
  { key: "margin", label: "Margin", firstDir: "desc" },
  { key: "net", label: "Net after payroll", firstDir: "desc" },
  { key: "house", label: "House overhead", firstDir: "desc" },
  { key: "netHouse", label: "Net after house", firstDir: "desc" },
  { key: "status", label: "Status" },
] as const satisfies readonly SortColumn<string>[];

type ColumnKey = (typeof COLUMNS)[number]["key"];

const STATUS_RANK: Record<ProjectPlStatus, number> = {
  Estimate: 0,
  "In progress": 1,
  Final: 2,
};

function compareNet(a: number | null, b: number | null, dir: SortDir): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return compareNumber(a, b, dir);
}

function compareRow(a: ProjectPlTableRow, b: ProjectPlTableRow, sort: SortState<ColumnKey>): number {
  switch (sort.key) {
    case "event":
      return compareText(a.eventName, b.eventName, sort.dir);
    case "client":
      return compareText(a.client, b.client, sort.dir) || compareText(a.eventName, b.eventName, "asc");
    case "date":
      return compareText(a.startDate, b.startDate, sort.dir) || compareText(a.eventName, b.eventName, "asc");
    case "revenue":
      return compareNumber(a.revenue, b.revenue, sort.dir);
    case "directCosts":
      return compareNumber(a.directCosts, b.directCosts, sort.dir);
    case "grossProfit":
      return compareNumber(a.grossProfit, b.grossProfit, sort.dir);
    case "margin":
      return compareNumber(a.marginPct, b.marginPct, sort.dir);
    case "net":
      return compareNet(a.netAfterPayroll, b.netAfterPayroll, sort.dir);
    case "house":
      return compareNumber(a.houseOverhead, b.houseOverhead, sort.dir);
    case "netHouse":
      return compareNumber(a.netAfterHouse, b.netAfterHouse, sort.dir);
    case "status":
      return compareNumber(STATUS_RANK[a.status], STATUS_RANK[b.status], sort.dir) || compareText(a.eventName, b.eventName, "asc");
  }
}

function NetCell({ value }: { value: number | null }) {
  if (value == null) return PAYROLL_PENDING_LABEL;
  return <span className={value < 0 ? "neg" : undefined}>{formatMoney(value)}</span>;
}

function SignedMoney({ value }: { value: number }) {
  return <span className={value < 0 ? "neg" : undefined}>{formatMoney(value)}</span>;
}

function NetAfterHouseCell({
  value,
  pct,
  beforePayroll = false,
}: {
  value: number | null;
  pct: number | null;
  beforePayroll?: boolean;
}) {
  if (value == null || pct == null) return "—";
  return (
    <>
      <SignedMoney value={value} />
      <p className="quiet">
        {formatMarginPct(pct)} of revenue
        {beforePayroll ? ` · ${NET_AFTER_HOUSE_PENDING_LABEL}` : ""}
      </p>
    </>
  );
}

/** Whole-slice net after house. A mix of known and pending payroll is not one total. */
function NetAfterHouseTotal({ slice }: { slice: RollupSlice }) {
  const display = houseRollupDisplay(slice);
  if (!display) return "—";
  return <NetAfterHouseCell value={display.amount} pct={display.pctOfRevenue} beforePayroll={display.beforePayroll} />;
}

function DealLinks({ name, deals }: { name: string; deals: { id: string; eventName: string }[] }) {
  if (deals.length === 0) return <strong>{name}</strong>;
  return (
    <>
      <Link href={`/crm/deals/${deals[0].id}`}>{name}</Link>
      {deals.length > 1 ? (
        <p className="quiet">
          +{deals.length - 1}{" "}
          {deals.slice(1).map((deal) => (
            <Link key={deal.id} href={`/crm/deals/${deal.id}`}>{deal.eventName}</Link>
          ))}
        </p>
      ) : null}
    </>
  );
}

function KnownPayrollRow({ total, known }: { total: number; known: PayrollKnown }) {
  if (known.count === 0 || known.count === total) return null;
  return (
    <tr>
      <td data-label="Event">{payrollNetLabel(known.count, total)}</td>
      <td data-label="Client">{known.count}</td>
      <td data-label="Date" />
      <td data-label="Revenue">{formatMoney(known.revenue)}</td>
      <td data-label="Direct costs">{formatMoney(known.directCosts)}</td>
      <td data-label="Gross profit">{formatMoney(known.grossProfit)}</td>
      <td data-label="Margin" />
      <td data-label="Net after payroll"><NetCell value={known.netAfterPayroll} /></td>
      <td data-label="House overhead"><SignedMoney value={known.houseOverhead} /></td>
      <td data-label="Net after house">
        <NetAfterHouseCell value={known.netAfterHouse} pct={marginPercent(known.revenue, known.netAfterHouse ?? 0)} />
      </td>
      <td data-label="Status" />
    </tr>
  );
}

export default function ProjectPlTable({ rows, totals }: { rows: ProjectPlTableRow[]; totals: RollupTotals }) {
  const [sort, setSort] = useState<SortState<ColumnKey>>({ key: "date", dir: "desc" });
  const ordered = useMemo(() => {
    return rows
      .map((row, index) => ({ row, index }))
      .sort((a, b) => compareRow(a.row, b.row, sort) || a.index - b.index)
      .map((item) => item.row);
  }, [rows, sort]);
  const mixed = totals.untrackedCount > 0;

  return (
    <>
      {mixed ? (
        <p className="warn" role="status">
          <strong>{COSTS_UNTRACKED_WARNING}</strong> Margin below is not a final profit number. Fully tracked projects are totaled separately.
        </p>
      ) : null}
      {totals.pendingPayrollCount > 0 ? <p className="note">{PAYROLL_PENDING_NOTE}</p> : null}
      <MobileSort label="Sort projects" columns={COLUMNS} sort={sort} onSort={setSort} />
      <div className="table-wrap">
        <table className="crm-table">
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <SortableTh
                  key={column.key}
                  label={column.label}
                  column={column.key}
                  sort={sort}
                  onSort={setSort}
                  firstDir={"firstDir" in column ? column.firstDir : "asc"}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {ordered.map((row) => {
              const overstated = marginIsOverstated(row.costCoverage);
              return (
                <tr key={row.lassoEventId}>
                  <td data-label="Event">
                    <DealLinks name={row.eventName} deals={row.deals} />
                    <p className="quiet">{row.lassoCode}</p>
                  </td>
                  <td data-label="Client">{row.client}</td>
                  <td data-label="Date">{row.dateLabel}</td>
                  <td data-label="Revenue">{formatMoney(row.revenue)}</td>
                  <td data-label="Direct costs">{formatMoney(row.directCosts)}</td>
                  <td data-label="Gross profit">
                    <span className={row.grossProfit < 0 ? "neg" : undefined}>{formatMoney(row.grossProfit)}</span>
                  </td>
                  <td data-label="Margin">
                    {formatMarginPct(row.marginPct)}
                    {overstated ? <p className="quiet">Costs not fully tracked</p> : null}
                  </td>
                  <td data-label="Net after payroll"><NetCell value={row.netAfterPayroll} /></td>
                  <td data-label="House overhead"><SignedMoney value={row.houseOverhead} /></td>
                  <td data-label="Net after house">
                    <NetAfterHouseCell
                      value={row.netAfterHouse}
                      pct={row.netAfterHousePct}
                      beforePayroll={row.netAfterHouseBeforePayroll}
                    />
                  </td>
                  <td data-label="Status"><PlStatus status={row.status} /></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            {mixed ? (
              <tr>
                <td data-label="Event">Fully tracked</td>
                <td data-label="Client">{totals.fullyTracked.count}</td>
                <td data-label="Date" />
                <td data-label="Revenue">{formatMoney(totals.fullyTracked.revenue)}</td>
                <td data-label="Direct costs">{formatMoney(totals.fullyTracked.directCosts)}</td>
                <td data-label="Gross profit">{formatMoney(totals.fullyTracked.grossProfit)}</td>
                <td data-label="Margin">{formatMarginPct(totals.fullyTracked.marginPct)}</td>
                <td data-label="Net after payroll">
                  {totals.fullyTracked.pendingPayrollCount > 0 ? "—" : <NetCell value={totals.fullyTracked.netAfterPayroll} />}
                </td>
                <td data-label="House overhead"><SignedMoney value={totals.fullyTracked.houseOverhead} /></td>
                <td data-label="Net after house"><NetAfterHouseTotal slice={totals.fullyTracked} /></td>
                <td data-label="Status" />
              </tr>
            ) : null}
            {mixed && totals.fullyTracked.pendingPayrollCount > 0 ? (
              <KnownPayrollRow total={totals.fullyTracked.count} known={totals.fullyTracked.payrollKnown} />
            ) : null}
            <tr>
              <td data-label="Event">{mixed ? "All projects" : "Total"}</td>
              <td data-label="Client">{totals.count}</td>
              <td data-label="Date" />
              <td data-label="Revenue">{formatMoney(totals.revenue)}</td>
              <td data-label="Direct costs">{formatMoney(totals.directCosts)}</td>
              <td data-label="Gross profit">{formatMoney(totals.grossProfit)}</td>
              <td data-label="Margin">{mixed ? "Overstated" : formatMarginPct(totals.marginPct)}</td>
              <td data-label="Net after payroll">
                {totals.pendingPayrollCount > 0 ? "—" : <NetCell value={totals.netAfterPayroll} />}
              </td>
              <td data-label="House overhead"><SignedMoney value={totals.houseOverhead} /></td>
              <td data-label="Net after house"><NetAfterHouseTotal slice={totals} /></td>
              <td data-label="Status" />
            </tr>
            {totals.pendingPayrollCount > 0 ? <KnownPayrollRow total={totals.count} known={totals.payrollKnown} /> : null}
          </tfoot>
        </table>
      </div>
    </>
  );
}
