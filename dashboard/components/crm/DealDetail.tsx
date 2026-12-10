"use client";

import Link from "next/link";
import { useState } from "react";
import Badge from "./Badge";
import EstimatedValueField from "./EstimatedValueField";
import FollowUpForm, { type FollowUpValue } from "./FollowUpForm";
import { crmSend } from "./api";
import { formatEventWhen, formatMoney, phoneHref, phoneLabel } from "../../lib/crm/format";
import { estimatedValueIssueFromField } from "../../lib/crm/money";
import { followUpStatus } from "../../lib/crm/status";
import { formatWhen } from "../../lib/time";
import { LEAD_SOURCES, LOST_REASONS, STAGES } from "../../lib/crm/types";
import type { Company, Contact, TeamMember } from "../../lib/crm/types";
import type { DealView } from "../../lib/crm/view";

export default function DealDetail({
  initial,
  companies,
  contacts,
  team,
  today,
  me,
  aside = null,
}: {
  initial: DealView;
  companies: Company[];
  contacts: Contact[];
  team: TeamMember[];
  today: string;
  me: { name: string; email: string };
  /** Owner and Sales only. Omit for every other role so the P&L is not in the page. */
  aside?: React.ReactNode;
}) {
  const [deal, setDeal] = useState(initial);
  const [companyId, setCompanyId] = useState(initial.companyId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const people = contacts.filter((contact) => contact.companyId === companyId);
  const status = followUpStatus(deal, today);
  const phone = phoneHref(deal.contactPhone);
  const mail = mailto(deal, me.name);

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

  function take(data: Record<string, unknown>) {
    const next = data.deal as DealView | undefined;
    if (next) {
      setDeal(next);
      setCompanyId(next.companyId);
    }
  }

  async function saveFollowUp(value: FollowUpValue) {
    await run(async () => {
      take(await crmSend(`/api/crm/deals/${deal.id}`, "PATCH", value));
    });
  }

  return (
    <div className="split">
      <section className="card">
        <header>
          <p className="quiet"><Link href="/crm">Pipeline</Link></p>
          <h2>{deal.eventName}</h2>
          <p>
            <Badge status={status} /> {deal.stale ? <span className="badge badge-stale">Stale quote · {deal.staleDays} days quiet</span> : null}
          </p>
          <p className="quiet">{deal.companyName} · {formatEventWhen(deal.eventStart, deal.eventEnd)} · {formatMoney(deal.value)}</p>
        </header>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {deal.stage === "Won" && status !== "Snoozed / Future" ? (
          <p className="warn"><strong>This event is won.</strong> Set a 9- or 10-month reminder so someone pitches next year.</p>
        ) : null}
        {deal.stale ? (
          <p className="warn"><strong>Stale quote.</strong> Quote Sent and Negotiating deals with no activity for 5 days need a nudge.</p>
        ) : null}
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const issue = estimatedValueIssueFromField(form.get("value"));
            if (issue) {
              setError(issue);
              return;
            }
            setError("");
            const body: Record<string, unknown> = Object.fromEntries(form.entries());
            body.repeatClient = form.get("repeatClient") === "on";
            void run(async () => {
              take(await crmSend(`/api/crm/deals/${deal.id}`, "PATCH", body));
            });
          }}
        >
          <label className="field"><span>Event name</span><input name="eventName" defaultValue={deal.eventName} required /></label>
          <label className="field">
            <span>Stage</span>
            <select name="stage" defaultValue={deal.stage}>
              {STAGES.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Lost reason</span>
            <select name="lostReason" defaultValue={deal.lostReason ?? ""}>
              <option value="">Not lost</option>
              {LOST_REASONS.map((reason) => <option key={reason}>{reason}</option>)}
            </select>
          </label>
          <label className="field"><span>Lost note</span><input name="lostNote" defaultValue={deal.lostNote ?? ""} /></label>
          <label className="field">
            <span>Company</span>
            <select name="companyId" value={companyId} onChange={(event) => setCompanyId(event.target.value)}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Contact</span>
            <select name="contactId" key={companyId} defaultValue={people.some((person) => person.id === deal.contactId) ? deal.contactId : people[0]?.id}>
              {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Owner</span>
            <select name="ownerEmail" defaultValue={deal.ownerEmail}>
              {team.map((person) => <option key={person.email} value={person.email}>{person.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Venue</span><input name="venue" defaultValue={deal.venue} /></label>
          <div className="two">
            <label className="field"><span>Event start</span><input name="eventStart" type="date" defaultValue={deal.eventStart} required /></label>
            <label className="field"><span>Event end</span><input name="eventEnd" type="date" defaultValue={deal.eventEnd ?? ""} /></label>
          </div>
          <div className="two">
            <EstimatedValueField defaultValue={deal.value} onIssue={setError} />
            <label className="field"><span>Guest count</span><input name="guestCount" type="number" min="0" step="1" defaultValue={deal.guestCount} /></label>
          </div>
          <label className="field">
            <span>Lead source</span>
            <select name="source" defaultValue={deal.source}>
              {LEAD_SOURCES.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Lasso quote URL</span>
            <input name="lassoUrl" defaultValue={deal.lassoUrl} placeholder="https://app.lasso.io/quotes/…" />
          </label>
          {deal.lassoUrl ? <p><a href={deal.lassoUrl} target="_blank" rel="noreferrer">Open Lasso quote</a></p> : null}
          <label className="checkline">
            <input name="repeatClient" type="checkbox" defaultChecked={deal.repeatClient} />
            <span>Repeat client</span>
          </label>
          <button className="primary solid" type="submit" disabled={busy}>{busy ? "Saving…" : "Save deal"}</button>
        </form>
      </section>
      <div className="stack">
        {aside}
        <section className="card">
          <header>
            <h2>Follow-up</h2>
            <p>One click sets the date. The badge is the status the board and the morning Slack use.</p>
          </header>
          <FollowUpForm
            key={`${deal.followUpDate ?? ""}-${deal.followUpNote ?? ""}-${deal.followUpAssigneeEmail ?? ""}-${deal.stage}`}
            today={today}
            team={team}
            stage={deal.stage}
            lastActivityAt={deal.lastActivityAt}
            followUpDate={deal.followUpDate}
            followUpNote={deal.followUpNote}
            followUpAssigneeEmail={deal.followUpAssigneeEmail}
            ownerEmail={deal.ownerEmail}
            busy={busy}
            onSave={saveFollowUp}
            onRebook={async (months) => {
              await run(async () => {
                take(await crmSend(`/api/crm/deals/${deal.id}`, "PATCH", { rebookMonths: months }));
              });
            }}
          />
        </section>
        <section className="card">
          <header>
            <h2>Reach out</h2>
            <p>{deal.contactName}{deal.contactEmail ? ` · ${deal.contactEmail}` : ""}{deal.contactPhone ? ` · ` : ""}{phone ? <a href={phone}>{phoneLabel(deal.contactPhone)}</a> : null}</p>
          </header>
          <p className="template">{emailBody(deal, me.name)}</p>
          <div className="inline-actions">
            <a className="primary solid" href={mail}>Email follow-up</a>
            <button
              className="text-action"
              type="button"
              disabled={busy}
              onClick={() => void run(async () => {
                take(await crmSend(`/api/crm/deals/${deal.id}/touch`, "POST", { kind: "email", text: `Email follow-up logged for ${deal.eventName}.` }));
              })}
            >
              Log email
            </button>
            {phone ? <a className="text-action" href={phone}>Call</a> : null}
            <button
              className="text-action"
              type="button"
              disabled={busy}
              onClick={() => void run(async () => {
                take(await crmSend(`/api/crm/deals/${deal.id}/touch`, "POST", {
                  kind: "call",
                  text: `Call with ${deal.contactName}. Confirm the date, guest count, who decides, and the next reminder.`,
                }));
              })}
            >
              Log call
            </button>
          </div>
          <p className="quiet">Call outline: confirm the date and venue, ask who else decides, confirm they opened the Lasso quote, then set the next reminder before you hang up.</p>
        </section>
        <section className="card">
          <header><h2>Activity</h2></header>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const text = note.trim();
              if (!text) return;
              void run(async () => {
                take(await crmSend(`/api/crm/deals/${deal.id}/touch`, "POST", { kind: "note", text }));
                setNote("");
              });
            }}
          >
            <label className="field">
              <span>Add a note</span>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <button className="primary solid" type="submit" disabled={busy || !note.trim()}>Save note</button>
          </form>
          <ul className="activity">
            {[...deal.activities].reverse().map((item) => (
              <li key={item.id}>
                <time dateTime={item.at}>{formatWhen(new Date(item.at), today)}</time>
                <strong>{item.kind}</strong>
                <p>{item.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function emailBody(deal: DealView, sender: string): string {
  return [
    `Hi ${deal.contactName.split(" ")[0]},`,
    ``,
    `Checking in on ${deal.eventName} (${formatEventWhen(deal.eventStart, deal.eventEnd)}) at ${deal.venue}.`,
    `We scoped the AV around ${formatMoney(deal.value)} for ${deal.guestCount.toLocaleString()} guests.`,
    deal.lassoUrl ? `Quote: ${deal.lassoUrl}` : `I can send the Lasso quote whenever you want to review it.`,
    ``,
    `Happy to walk the room or adjust the package.`,
    ``,
    sender,
    `FDC Event Technology`,
  ].join("\n");
}

function mailto(deal: DealView, sender: string): string {
  const subject = `FDC follow-up · ${deal.eventName}`;
  return `mailto:${deal.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody(deal, sender))}`;
}
