"use client";

import { useMemo, useState } from "react";
import {
  HOUSE_OVERHEAD_RATE,
  formatMarginPct,
  houseAllocation,
  rollupTotals,
  type ProjectPlStatus,
  type ProjectPlSummary,
} from "../../lib/crm/pl";
import { formatEventWhen } from "../../lib/crm/format";
import type { NeedsRoutingCharge } from "../../lib/crm/needs-routing";
import {
  isOpenProjectPlStatus,
  type ProjectPlStatusFilter,
} from "../../lib/crm/pl-status";
import { crmSend } from "./api";
import NeedsRoutingPanel from "./NeedsRoutingPanel";
import ProjectPlTable, { type ProjectPlTableRow } from "./ProjectPlTable";

type DealLink = { id: string; eventName: string };

function toRow(row: ProjectPlSummary, deals: DealLink[]): ProjectPlTableRow {
  const house = houseAllocation({
    contracted: row.revenue,
    grossProfit: row.grossProfit,
    inHousePayroll: row.inHousePayroll,
  });
  return {
    lassoEventId: row.lassoEventId,
    eventName: row.eventName,
    lassoCode: row.lassoCode,
    client: row.client,
    startDate: row.startDate,
    dateLabel: formatEventWhen(row.startDate, row.endDate),
    revenue: row.revenue,
    directCosts: row.directCosts,
    inHousePayroll: row.inHousePayroll,
    netAfterPayroll: row.netAfterPayroll,
    houseOverhead: house.houseOverhead,
    netAfterHouse: house.netAfterHouse,
    netAfterHousePct: house.pctOfRevenue,
    netAfterHouseBeforePayroll: house.beforePayroll,
    status: row.status,
    deals,
  };
}

export default function ProjectPlBoard({
  events,
  deals,
  canManage,
  initialTab,
  routing,
}: {
  events: ProjectPlSummary[];
  deals: Record<string, DealLink[]>;
  canManage: boolean;
  initialTab: "pl" | "routing";
  routing: { pending: NeedsRoutingCharge[]; shows: string[]; error?: string };
}) {
  const [tab, setTab] = useState<"pl" | "routing">(canManage ? initialTab : "pl");
  const [filter, setFilter] = useState<ProjectPlStatusFilter>("all");
  const [rows, setRows] = useState(events);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const pendingCount = routing.pending.length;

  const visible = useMemo(() => {
    if (filter === "open") return rows.filter((row) => isOpenProjectPlStatus(row.status));
    if (filter === "final") return rows.filter((row) => row.status === "Final");
    return rows;
  }, [filter, rows]);

  const tableRows = visible.map((row) => toRow(row, deals[row.lassoEventId] ?? []));

  async function setStatus(lassoEventId: string, status: ProjectPlStatus) {
    setBusyId(lassoEventId);
    setMessage("");
    try {
      await crmSend(`/api/crm/pl/${lassoEventId}/status`, "POST", { status });
      setRows((current) => current.map((row) => (row.lassoEventId === lassoEventId ? { ...row, status } : row)));
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "That status did not save.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      {canManage ? (
        <div className="pl-tabs" role="tablist" aria-label="Project P&L views">
          <button type="button" role="tab" aria-selected={tab === "pl"} onClick={() => setTab("pl")}>
            Project P&L
          </button>
          <button type="button" role="tab" aria-selected={tab === "routing"} onClick={() => setTab("routing")}>
            Needs Routing
            <em>{pendingCount}</em>
          </button>
        </div>
      ) : null}

      {tab === "routing" && canManage ? (
        <NeedsRoutingPanel initialPending={routing.pending} shows={routing.shows} error={routing.error} />
      ) : (
        <section className="card">
          <header>
            <h2>Projects</h2>
            <p>
              Revenue is contracted, before tax. Payroll is in-house wages for the project and is not part of direct costs. House overhead is {formatMarginPct(HOUSE_OVERHEAD_RATE * 100)} of each show&apos;s contracted revenue, a benchmark for rent, utilities, and other general overhead.
            </p>
          </header>
          {message ? <p className="error">{message}</p> : null}
          <div className="filter-group pl-status-filter" role="group" aria-label="Project status">
            <span className="label">Show</span>
            {([
              ["all", "All"],
              ["open", "Open / In progress"],
              ["final", "Final"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                className="pill"
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {tableRows.length === 0 ? <p>No projects in this view.</p> : (
            <ProjectPlTable
              rows={tableRows}
              totals={rollupTotals(visible)}
              canManage={canManage}
              busyId={busyId}
              onMarkFinal={(id) => void setStatus(id, "Final")}
              onReopen={(id) => void setStatus(id, "In progress")}
            />
          )}
        </section>
      )}
    </>
  );
}
