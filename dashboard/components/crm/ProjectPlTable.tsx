"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { formatMoney } from "../../lib/crm/format";
import { compareNumber, compareText, type SortDir, type SortState } from "../../lib/crm/sort";
import { MobileSort, SortableTh, type SortColumn } from "./SortHeader";
import {
  NET_AFTER_HOUSE_PENDING_LABEL,
  PAYROLL_PENDING_NOTE,
  displayPayrollCost,
  formatMarginPct,
  houseRollupDisplay,
  marginPercent,
  payrollCostFromGross,
  payrollNetLabel,
  type PayrollKnown,
  type ProjectPlStatus,
  type RollupSlice,
  type ProjectPlRecord,
  type RollupTotals,
} from "../../lib/crm/pl";
import PlStatus from "./PlStatus";
import ProjectPlCharges from "./ProjectPlCharges";

export type ProjectPlTableRow = {
  lassoEventId: string;
  eventName: string;
  lassoCode: string;
  client: string;
  startDate: string;
  dateLabel: string;
  revenue: number;
  directCosts: number;
  inHousePayroll: number | null;
  netAfterPayroll: number | null;
  houseOverhead: number;
  netAfterHouse: number;
  netAfterHousePct: number;
  netAfterHouseBeforePayroll: boolean;
  status: ProjectPlStatus;
  deals: { id: string; eventName: string }[];
};

const COLUMNS = [
  { key: "event", label: "Event" },
  { key: "client", label: "Client" },
  { key: "date", label: "Date", firstDir: "desc" },
  { key: "revenue", label: "Revenue", firstDir: "desc" },
  { key: "directCosts", label: "Direct costs", firstDir: "desc" },
  { key: "payroll", label: "Payroll", firstDir: "desc" },
  { key: "house", label: "House overhead", firstDir: "desc" },
  { key: "net", label: "Net", firstDir: "desc" },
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
    case "payroll":
      return compareNet(rowPayroll(a), rowPayroll(b), sort.dir);
    case "house":
      return compareNumber(a.houseOverhead, b.houseOverhead, sort.dir);
    case "net":
      return compareNumber(a.netAfterHouse, b.netAfterHouse, sort.dir);
    case "status":
      return compareNumber(STATUS_RANK[a.status], STATUS_RANK[b.status], sort.dir) || compareText(a.eventName, b.eventName, "asc");
  }
}

function rowPayroll(row: Pick<ProjectPlTableRow, "revenue" | "directCosts" | "inHousePayroll" | "netAfterPayroll">): number | null {
  return displayPayrollCost(row);
}

function PayrollCell({ value }: { value: number | null }) {
  if (value == null) return "—";
  return <SignedMoney value={value} />;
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

function DealPanelLinks({ deals }: { deals: { id: string; eventName: string }[] }) {
  if (deals.length === 0) return null;
  return (
    <p className="quiet pl-deal-links">
      {deals.length === 1 ? (
        <>
          <Link href={`/crm/deals/${deals[0].id}`}>Open CRM deal</Link>
          {" · "}
          {deals[0].eventName}
        </>
      ) : (
        <>
          Open CRM deals:{" "}
          {deals.map((deal, index) => (
            <Fragment key={deal.id}>
              {index > 0 ? " · " : null}
              <Link href={`/crm/deals/${deal.id}`}>{deal.eventName}</Link>
            </Fragment>
          ))}
        </>
      )}
    </p>
  );
}

type ChargeState =
  | { status: "loading" }
  | { status: "empty" }
  | { status: "error"; message: string }
  | { status: "ready"; record: ProjectPlRecord };

function slicePayroll(grossProfit: number, netAfterPayroll: number | null, pending: number): number | null {
  if (pending > 0) return null;
  return payrollCostFromGross(grossProfit, netAfterPayroll);
}

function KnownPayrollRow({ total, known }: { total: number; known: PayrollKnown }) {
  if (known.count === 0 || known.count === total) return null;
  const payroll = payrollCostFromGross(known.grossProfit, known.netAfterPayroll);
  return (
    <tr>
      <td data-label="Event">{payrollNetLabel(known.count, total)}</td>
      <td data-label="Client">{known.count}</td>
      <td data-label="Date" />
      <td data-label="Revenue">{formatMoney(known.revenue)}</td>
      <td data-label="Direct costs">{formatMoney(known.directCosts)}</td>
      <td data-label="Payroll"><PayrollCell value={payroll} /></td>
      <td data-label="House overhead"><SignedMoney value={known.houseOverhead} /></td>
      <td data-label="Net">
        <NetAfterHouseCell value={known.netAfterHouse} pct={marginPercent(known.revenue, known.netAfterHouse ?? 0)} />
      </td>
      <td data-label="Status" />
    </tr>
  );
}

export default function ProjectPlTable({
  rows,
  totals,
  canManage = false,
  busyId = null,
  onMarkFinal,
  onReopen,
}: {
  rows: ProjectPlTableRow[];
  totals: RollupTotals;
  canManage?: boolean;
  busyId?: string | null;
  onMarkFinal?: (lassoEventId: string) => void;
  onReopen?: (lassoEventId: string) => void;
}) {
  const [sort, setSort] = useState<SortState<ColumnKey>>({ key: "date", dir: "desc" });
  const [openId, setOpenId] = useState<string | null>(null);
  const [charges, setCharges] = useState<Record<string, ChargeState>>({});
  const ordered = useMemo(() => {
    return rows
      .map((row, index) => ({ row, index }))
      .sort((a, b) => compareRow(a.row, b.row, sort) || a.index - b.index)
      .map((item) => item.row);
  }, [rows, sort]);
  const mixed = totals.untrackedCount > 0;

  async function toggleRow(lassoEventId: string) {
    const next = openId === lassoEventId ? null : lassoEventId;
    setOpenId(next);
    if (!next || charges[lassoEventId]?.status === "ready" || charges[lassoEventId]?.status === "empty") return;
    setCharges((current) => ({ ...current, [lassoEventId]: { status: "loading" } }));
    try {
      const response = await fetch(`/api/crm/pl/${lassoEventId}`);
      const data = (await response.json().catch(() => ({}))) as { record?: ProjectPlRecord | null; error?: string };
      if (!response.ok) throw new Error(data.error || "Charges could not be loaded.");
      setCharges((current) => ({
        ...current,
        [lassoEventId]: data.record ? { status: "ready", record: data.record } : { status: "empty" },
      }));
    } catch (caught) {
      setCharges((current) => ({
        ...current,
        [lassoEventId]: { status: "error", message: caught instanceof Error ? caught.message : "Charges could not be loaded." },
      }));
    }
  }

  return (
    <>
      {totals.pendingPayrollCount > 0 ? <p className="note">{PAYROLL_PENDING_NOTE}</p> : null}
      <MobileSort label="Sort projects" columns={COLUMNS} sort={sort} onSort={setSort} />
      <div className="table-wrap">
        <table className="crm-table pl-table">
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
              const open = openId === row.lassoEventId;
              return (
                <Fragment key={row.lassoEventId}>
                <tr
                  className={open ? "pl-row is-open" : "pl-row"}
                  onClick={() => void toggleRow(row.lassoEventId)}
                >
                  <td data-label="Event">
                    <div className="pl-event-cell">
                      <button
                        className="pl-expand"
                        type="button"
                        aria-expanded={open}
                        aria-label={open ? `Hide charges for ${row.eventName}` : `Show charges for ${row.eventName}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          void toggleRow(row.lassoEventId);
                        }}
                      >
                        {open ? "▾" : "▸"}
                      </button>
                      <div>
                        <strong>{row.eventName}</strong>
                        <p className="quiet">{row.lassoCode}</p>
                      </div>
                    </div>
                  </td>
                  <td data-label="Client">{row.client}</td>
                  <td data-label="Date">{row.dateLabel}</td>
                  <td data-label="Revenue">{formatMoney(row.revenue)}</td>
                  <td data-label="Direct costs">{formatMoney(row.directCosts)}</td>
                  <td data-label="Payroll"><PayrollCell value={rowPayroll(row)} /></td>
                  <td data-label="House overhead"><SignedMoney value={row.houseOverhead} /></td>
                  <td data-label="Net">
                    <NetAfterHouseCell
                      value={row.netAfterHouse}
                      pct={row.netAfterHousePct}
                      beforePayroll={row.netAfterHouseBeforePayroll}
                    />
                  </td>
                  <td data-label="Status">
                    <div className="pl-status-cell">
                      <PlStatus status={row.status} />
                      {canManage && (row.status === "In progress" || row.status === "Estimate") ? (
                        <button
                          className="pl-action"
                          type="button"
                          disabled={busyId === row.lassoEventId}
                          onClick={(event) => {
                            event.stopPropagation();
                            onMarkFinal?.(row.lassoEventId);
                          }}
                        >
                          Mark Final
                        </button>
                      ) : null}
                      {canManage && row.status === "Final" ? (
                        <button
                          className="pl-action quiet-action"
                          type="button"
                          disabled={busyId === row.lassoEventId}
                          onClick={(event) => {
                            event.stopPropagation();
                            onReopen?.(row.lassoEventId);
                          }}
                        >
                          Reopen
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
                {open ? (
                  <tr className="pl-detail-row">
                    <td colSpan={COLUMNS.length} data-label="Charges">
                      <DealPanelLinks deals={row.deals} />
                      <ProjectPlCharges state={charges[row.lassoEventId] ?? { status: "loading" }} />
                    </td>
                  </tr>
                ) : null}
                </Fragment>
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
                <td data-label="Payroll">
                  <PayrollCell value={slicePayroll(totals.fullyTracked.grossProfit, totals.fullyTracked.netAfterPayroll, totals.fullyTracked.pendingPayrollCount)} />
                </td>
                <td data-label="House overhead"><SignedMoney value={totals.fullyTracked.houseOverhead} /></td>
                <td data-label="Net"><NetAfterHouseTotal slice={totals.fullyTracked} /></td>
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
              <td data-label="Payroll">
                <PayrollCell value={slicePayroll(totals.grossProfit, totals.netAfterPayroll, totals.pendingPayrollCount)} />
              </td>
              <td data-label="House overhead"><SignedMoney value={totals.houseOverhead} /></td>
              <td data-label="Net"><NetAfterHouseTotal slice={totals} /></td>
              <td data-label="Status" />
            </tr>
            {totals.pendingPayrollCount > 0 ? <KnownPayrollRow total={totals.count} known={totals.payrollKnown} /> : null}
          </tfoot>
        </table>
      </div>
    </>
  );
}
