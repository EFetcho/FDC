"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import Badge from "./Badge";
import BirthdayFields from "./BirthdayFields";
import BirthdayWidget from "./BirthdayWidget";
import EstimatedValueField from "./EstimatedValueField";
import FollowUpForm, { type FollowUpValue } from "./FollowUpForm";
import { crmSend } from "./api";
import { parseBirthdayParts } from "../../lib/crm/birthday";
import { formatEventWhen, formatMoney } from "../../lib/crm/format";
import { estimatedValueIssueFromField } from "../../lib/crm/money";
import { pipelineKpis } from "../../lib/crm/status";
import { FOLLOW_UP_STATUSES, LEAD_SOURCES, LOST_REASONS, STAGES } from "../../lib/crm/types";
import type { Company, Contact, FollowUpStatus, LeadSource, LostReason, Stage, TeamMember } from "../../lib/crm/types";
import { sortDeals, type DealSortKey, type DealView } from "../../lib/crm/view";
import { MobileSort, SortableTh, type SortColumn } from "./SortHeader";
import type { SortState } from "../../lib/crm/sort";

const DEAL_COLUMNS = [
  { key: "event", label: "Event" },
  { key: "status", label: "Status" },
  { key: "stage", label: "Stage" },
  { key: "value", label: "Value", firstDir: "desc" },
  { key: "followUp", label: "Follow-up" },
  { key: "owner", label: "Owner" },
  { key: "source", label: "Source" },
] as const satisfies readonly SortColumn<DealSortKey>[];

type Snapshot = {
  today: string;
  deals: DealView[];
  companies: Company[];
  contacts: Contact[];
  team: TeamMember[];
};

export default function Pipeline({ initial }: { initial: Snapshot }) {
  const [deals, setDeals] = useState(initial.deals);
  const [companies, setCompanies] = useState(initial.companies);
  const [contacts, setContacts] = useState(initial.contacts);
  const [team, setTeam] = useState(initial.team);
  const [status, setStatus] = useState<FollowUpStatus | "">("");
  const [stage, setStage] = useState<Stage | "">("");
  const [owner, setOwner] = useState("");
  const [source, setSource] = useState<LeadSource | "">("");
  const [query, setQuery] = useState("");
  const [tableSort, setTableSort] = useState<SortState<DealSortKey> | null>(null);
  const [view, setView] = useState<"board" | "table">("board");
  const [stageTab, setStageTab] = useState<Stage>("New Lead");
  const [reminderId, setReminderId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [lostFor, setLostFor] = useState<string | null>(null);
  const [lostReason, setLostReason] = useState<LostReason | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const today = initial.today;

  const kpis = useMemo(() => pipelineKpis(deals, today), [deals, today]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return deals.filter((deal) => {
      if (status && deal.status !== status) return false;
      if (stage && deal.stage !== stage) return false;
      if (owner && deal.ownerEmail !== owner) return false;
      if (source && deal.source !== source) return false;
      if (!q) return true;
      const hay = [deal.eventName, deal.companyName, deal.contactName, deal.venue, deal.ownerName, deal.source].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [deals, status, stage, owner, source, query]);
  const tableRows = useMemo(() => sortDeals(filtered, tableSort), [filtered, tableSort]);

  function absorb(data: Record<string, unknown>, removeId?: string) {
    if (Array.isArray(data.companies)) setCompanies(data.companies as Company[]);
    if (Array.isArray(data.contacts)) setContacts(data.contacts as Contact[]);
    if (Array.isArray(data.team)) setTeam(data.team as TeamMember[]);
    const deal = data.deal as DealView | undefined;
    if (!deal) return;
    setDeals((current) => {
      const next = current.filter((item) => item.id !== removeId);
      const index = next.findIndex((item) => item.id === deal.id);
      if (index === -1) return [deal, ...next];
      const copy = [...next];
      copy[index] = deal;
      return copy;
    });
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save.");
    } finally {
      setBusy(false);
    }
  }

  async function saveFollowUp(id: string, value: FollowUpValue) {
    await run(async () => {
      const data = await crmSend(`/api/crm/deals/${id}`, "PATCH", value);
      absorb(data);
      setReminderId(null);
    });
  }

  async function saveStage(id: string, next: Stage, reason?: LostReason) {
    await run(async () => {
      const data = await crmSend(`/api/crm/deals/${id}`, "PATCH", {
        stage: next,
        lostReason: reason,
      });
      absorb(data);
      setLostFor(null);
      setLostReason("");
    });
  }

  function requestStage(id: string, next: Stage) {
    if (deals.find((deal) => deal.id === id)?.stage === next) return;
    if (next === "Lost") {
      setLostFor(id);
      setLostReason("");
      return;
    }
    void saveStage(id, next);
  }

  return (
    <>
      <nav className="stats" aria-label="Pipeline summary">
        <div className="stat">
          <b>{formatMoney(kpis.openPipeline)}</b>
          <span>Open Pipeline</span>
        </div>
        <div className="stat">
          <b className="gold">{formatMoney(kpis.weighted)}</b>
          <span>Weighted Forecast</span>
          <small>Discovery 20% · Quote sent 50% · Negotiating 80%</small>
        </div>
        <button className="stat" type="button" onClick={() => setStatus(status === "Overdue" ? "" : "Overdue")}>
          <b className={kpis.overdue ? "hot" : ""}>{kpis.overdue}</b>
          <span>Overdue Follow-Ups</span>
        </button>
        <button className="stat" type="button" onClick={() => setStatus(status === "Due Today" ? "" : "Due Today")}>
          <b>{kpis.dueToday}</b>
          <span>Due Today</span>
        </button>
        <div className="stat">
          <b>{formatMoney(kpis.wonYtd)}</b>
          <span>Won YTD</span>
          <small>{kpis.year}</small>
        </div>
      </nav>

      <BirthdayWidget contacts={contacts} companies={companies} today={today} />

      {error ? <p className="error" role="alert">{error}</p> : null}

      <div className="crm-tools">
        <div className="filters">
          <div className="filter-group" role="group" aria-label="Follow-up status">
            <span className="label">Status</span>
            {FOLLOW_UP_STATUSES.map((item) => (
              <button key={item} className="pill" type="button" aria-pressed={status === item} onClick={() => setStatus(status === item ? "" : item)}>
                {item}
              </button>
            ))}
          </div>
          <div className="filter-group wide-only" role="group" aria-label="Stage">
            <span className="label">Stage</span>
            {STAGES.map((item) => (
              <button key={item} className="pill" type="button" aria-pressed={stage === item} onClick={() => setStage(stage === item ? "" : item)}>
                {item}
              </button>
            ))}
          </div>
          <div className="filter-group" role="group" aria-label="Owner">
            <span className="label">Owner</span>
            {team.map((person) => (
              <button key={person.email} className="pill" type="button" aria-pressed={owner === person.email} onClick={() => setOwner(owner === person.email ? "" : person.email)}>
                {person.name.split(" ")[0]}
              </button>
            ))}
          </div>
          <div className="filter-group" role="group" aria-label="Lead source">
            <span className="label">Source</span>
            {LEAD_SOURCES.map((item) => (
              <button key={item} className="pill" type="button" aria-pressed={source === item} onClick={() => setSource(source === item ? "" : item)}>
                {item}
              </button>
            ))}
          </div>
          <input className="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search events, venues, contacts" aria-label="Search the pipeline" />
        </div>
        <div className="inline-actions">
          <div className="view-toggle" role="group" aria-label="Pipeline layout">
            <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>Board</button>
            <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
          </div>
          <button className="primary solid" type="button" onClick={() => setCreating(true)}>New lead</button>
        </div>
      </div>
      <p className="quiet">{filtered.length} lead{filtered.length === 1 ? "" : "s"}</p>

      {view === "board" ? (
        <>
        <div className="stage-tabs" role="tablist" aria-label="Pipeline stage">
          {STAGES.map((column) => {
            const count = filtered.filter((deal) => deal.stage === column).length;
            return (
              <button key={column} type="button" role="tab" aria-selected={stageTab === column} onClick={() => setStageTab(column)}>
                {column === "Discovery / Site Visit" ? "Discovery" : column === "Quote Sent" ? "Quote" : column}
                <em>{count}</em>
              </button>
            );
          })}
        </div>
        <div className="board">
          {STAGES.map((column) => {
            const cards = filtered.filter((deal) => deal.stage === column);
            return (
              <section
                key={column}
                className={`column${stageTab === column ? " is-selected" : ""}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData("text/plain");
                  if (id) requestStage(id, column);
                }}
              >
                <header>
                  <h2>{column}</h2>
                  <em>{cards.length}</em>
                </header>
                {cards.map((deal) => (
                  <article key={deal.id} className="deal-card" draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", deal.id)}>
                    <header>
                      <Badge status={deal.status} />
                      {deal.stale ? <span className="badge badge-stale">Stale quote · {deal.staleDays}d</span> : null}
                    </header>
                    <h3><Link href={`/crm/deals/${deal.id}`}>{deal.eventName}</Link></h3>
                    <p>{deal.companyName}</p>
                    <p className="quiet">{formatEventWhen(deal.eventStart, deal.eventEnd)} · {deal.venue}</p>
                    <p><span className="money">{formatMoney(deal.value)}</span> · {deal.guestCount.toLocaleString()} guests</p>
                    <p className="quiet">{deal.ownerName} · {deal.source}</p>
                    <div className="card-actions">
                      <div className="reminder-anchor">
                        <button type="button" className="text-action" aria-expanded={reminderId === deal.id} onClick={() => setReminderId(reminderId === deal.id ? null : deal.id)}>
                          {deal.followUpDate ? "Reminder" : "Set reminder"}
                        </button>
                        {reminderId === deal.id ? (
                          <div className="popover" role="dialog" aria-label={`Reminder for ${deal.eventName}`}>
                            <FollowUpForm
                              today={today}
                              team={team}
                              stage={deal.stage}
                              lastActivityAt={deal.lastActivityAt}
                              followUpDate={deal.followUpDate}
                              followUpNote={deal.followUpNote}
                              followUpAssigneeEmail={deal.followUpAssigneeEmail}
                              ownerEmail={deal.ownerEmail}
                              busy={busy}
                              onSave={(value) => saveFollowUp(deal.id, value)}
                              onRebook={deal.stage === "Won" ? async (months) => {
                                await run(async () => {
                                  const data = await crmSend(`/api/crm/deals/${deal.id}`, "PATCH", { rebookMonths: months });
                                  absorb(data);
                                  setReminderId(null);
                                });
                              } : undefined}
                            />
                          </div>
                        ) : null}
                      </div>
                      <label>
                        <span className="sr">Stage for {deal.eventName}</span>
                        <select aria-label={`Stage for ${deal.eventName}`} value={deal.stage} onChange={(event) => requestStage(deal.id, event.target.value as Stage)}>
                          {STAGES.map((item) => <option key={item}>{item}</option>)}
                        </select>
                      </label>
                    </div>
                  </article>
                ))}
              </section>
            );
          })}
        </div>
        </>
      ) : (
        <div className="card">
          <MobileSort label="Sort deals" columns={DEAL_COLUMNS} sort={tableSort} onSort={setTableSort} />
          <div className="table-wrap">
          <table className="crm-table">
            <thead>
              <tr>
                {DEAL_COLUMNS.map((column) => (
                  <SortableTh
                    key={column.key}
                    label={column.label}
                    column={column.key}
                    sort={tableSort}
                    onSort={setTableSort}
                    firstDir={"firstDir" in column ? column.firstDir : "asc"}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((deal) => (
                <tr key={deal.id}>
                  <td data-label="Event">
                    <Link href={`/crm/deals/${deal.id}`}>{deal.eventName}</Link>
                    <p className="quiet">{deal.companyName} · {deal.venue}</p>
                    {deal.stale ? <span className="badge badge-stale">Stale quote · {deal.staleDays}d</span> : null}
                  </td>
                  <td data-label="Status"><Badge status={deal.status} /></td>
                  <td data-label="Stage">
                    <select aria-label={`Stage for ${deal.eventName}`} value={deal.stage} onChange={(event) => requestStage(deal.id, event.target.value as Stage)}>
                      {STAGES.map((item) => <option key={item}>{item}</option>)}
                    </select>
                  </td>
                  <td data-label="Value">{formatMoney(deal.value)}</td>
                  <td data-label="Follow-up">
                    <div className="reminder-anchor">
                      <button type="button" className="text-action" aria-expanded={reminderId === deal.id} onClick={() => setReminderId(reminderId === deal.id ? null : deal.id)}>
                        {deal.followUpDate ? formatEventWhen(deal.followUpDate) : "Set reminder"}
                      </button>
                      {reminderId === deal.id ? (
                        <div className="popover" role="dialog" aria-label={`Reminder for ${deal.eventName}`}>
                          <FollowUpForm
                            today={today}
                            team={team}
                            stage={deal.stage}
                            lastActivityAt={deal.lastActivityAt}
                            followUpDate={deal.followUpDate}
                            followUpNote={deal.followUpNote}
                            followUpAssigneeEmail={deal.followUpAssigneeEmail}
                            ownerEmail={deal.ownerEmail}
                            busy={busy}
                            onSave={(value) => saveFollowUp(deal.id, value)}
                          />
                        </div>
                      ) : null}
                    </div>
                  </td>
                  <td data-label="Owner">{deal.ownerName}</td>
                  <td data-label="Source">{deal.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {lostFor ? (
        <div className="modal-back">
          <form
            className="modal stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (!lostReason) return;
              void saveStage(lostFor, "Lost", lostReason);
            }}
          >
            <h2>Why was this lost?</h2>
            <label className="field">
              <span>Lost reason</span>
              <select value={lostReason} onChange={(event) => setLostReason(event.target.value as LostReason)} required>
                <option value="">Choose a reason</option>
                {LOST_REASONS.map((reason) => <option key={reason}>{reason}</option>)}
              </select>
            </label>
            <div className="inline-actions">
              <button className="primary solid" type="submit" disabled={busy || !lostReason}>Mark lost</button>
              <button className="text-action" type="button" onClick={() => setLostFor(null)}>Cancel</button>
            </div>
          </form>
        </div>
      ) : null}

      {creating ? (
        <NewLead
          companies={companies}
          contacts={contacts}
          team={team}
          today={today}
          busy={busy}
          onClose={() => setCreating(false)}
          onCreate={async (body) => {
            await run(async () => {
              const data = await crmSend("/api/crm/deals", "POST", body);
              absorb(data);
              setCreating(false);
            });
          }}
        />
      ) : null}
      <p className="quiet">Drag a card to another stage, or use the stage menu. Quote Sent and Negotiating deals with no activity for 5 days show a stale-quote badge.</p>
    </>
  );
}

function NewLead({
  companies,
  contacts,
  team,
  today,
  busy,
  onClose,
  onCreate,
}: {
  companies: Company[];
  contacts: Contact[];
  team: TeamMember[];
  today: string;
  busy: boolean;
  onClose: () => void;
  onCreate: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const [freshCompany, setFreshCompany] = useState(companies.length === 0);
  const [error, setError] = useState("");
  const companyContacts = contacts.filter((contact) => contact.companyId === companyId);
  return (
    <div className="modal-back">
      <form
        className="modal stack"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const issue = estimatedValueIssueFromField(form.get("value"));
          if (issue) {
            setError(issue);
            return;
          }
          const birthday = parseBirthdayParts(form.get("birthdayMonth"), form.get("birthdayDay"), form.get("birthdayYear"));
          if (birthday.issue) {
            setError(birthday.issue);
            return;
          }
          setError("");
          const body: Record<string, unknown> = Object.fromEntries(form.entries());
          body.repeatClient = form.get("repeatClient") === "on";
          if (freshCompany) body.companyId = "";
          void onCreate(body);
        }}
      >
        <h2>New lead</h2>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <label className="field"><span>Event name</span><input name="eventName" required /></label>
        <label className="field">
          <span>Company</span>
          <select name="companyId" value={freshCompany ? "" : companyId} onChange={(event) => { setFreshCompany(event.target.value === ""); setCompanyId(event.target.value); }}>
            <option value="">New company</option>
            {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
          </select>
        </label>
        {freshCompany ? <label className="field"><span>New company name</span><input name="companyName" required /></label> : null}
        {freshCompany || companyContacts.length === 0 ? (
          <>
            <label className="field"><span>Contact name</span><input name="contactName" required /></label>
            <label className="field"><span>Contact email</span><input name="contactEmail" type="email" /></label>
            <label className="field"><span>Contact phone</span><input name="contactPhone" /></label>
            <BirthdayFields />
          </>
        ) : (
          <label className="field">
            <span>Contact</span>
            <select name="contactId" defaultValue={companyContacts[0]?.id}>
              {companyContacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span>Venue</span><input name="venue" /></label>
        <label className="field"><span>Event date</span><input name="eventStart" type="date" required defaultValue={today} /></label>
        <EstimatedValueField defaultValue="0" onIssue={setError} />
        <label className="field"><span>Guest count</span><input name="guestCount" type="number" min="0" step="1" defaultValue="0" /></label>
        <label className="field">
          <span>Lead source</span>
          <select name="source" defaultValue="Website">
            {LEAD_SOURCES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Owner</span>
          <select name="ownerEmail" defaultValue={team[0]?.email}>
            {team.map((person) => <option key={person.email} value={person.email}>{person.name}</option>)}
          </select>
        </label>
        <label className="checkline"><input name="repeatClient" type="checkbox" /><span>Repeat client</span></label>
        <div className="inline-actions">
          <button className="primary solid" type="submit" disabled={busy}>{busy ? "Saving…" : "Add lead"}</button>
          <button className="text-action" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
