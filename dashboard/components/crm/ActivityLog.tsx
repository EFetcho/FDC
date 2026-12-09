"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { roleLabel } from "../../lib/crm/access";
import { AUDIT_LABELS, recentActionCount } from "../../lib/crm/audit";
import { formatWhen } from "../../lib/time";
import { AUDIT_ACTIONS } from "../../lib/crm/types";
import type { AuditAction, AuditEntry, Presence, TeamMember } from "../../lib/crm/types";

export default function ActivityLog({
  audit,
  presence,
  team,
  today,
}: {
  audit: AuditEntry[];
  presence: Presence[];
  team: TeamMember[];
  today: string;
}) {
  const [person, setPerson] = useState("");
  const [action, setAction] = useState<AuditAction | "">("");
  const now = useMemo(() => new Date(), []);
  const rows = audit.filter((entry) => {
    if (person && entry.actorEmail !== person) return false;
    if (action && entry.action !== action) return false;
    return true;
  });

  return (
    <div className="directory">
      <section className="card">
        <header>
          <h2>Team activity</h2>
          <p>Last sign-in, last time they used the CRM, and how many changes they made in the last 30 days.</p>
        </header>
        <div className="presence-grid">
          {team.map((member) => {
            const seen = presence.find((item) => item.email === member.email);
            return (
              <article key={member.email} className="presence-card">
                <strong>{member.name}</strong>
                <p className="quiet">{roleLabel(member.role)} · {member.email}</p>
                <p>Last sign-in: {seen?.lastSignInAt ? formatWhen(new Date(seen.lastSignInAt), today) : "No sign-in yet"}</p>
                <p>Last active: {seen?.lastActiveAt ? formatWhen(new Date(seen.lastActiveAt), today) : "No activity yet"}</p>
                <p><strong>{recentActionCount(audit, member.email, now)}</strong> actions in 30 days</p>
              </article>
            );
          })}
        </div>
      </section>
      <section className="card">
        <header>
          <h2>Change log</h2>
          <p>Who changed a deal, a follow-up, a value, a note, or a team setting, and what it was before.</p>
        </header>
        <div className="filter-group" role="group" aria-label="Filter by person">
          <span className="label">Person</span>
          <button type="button" className="pill" aria-pressed={person === ""} onClick={() => setPerson("")}>Everyone</button>
          {team.map((member) => (
            <button key={member.email} type="button" className="pill" aria-pressed={person === member.email} onClick={() => setPerson(person === member.email ? "" : member.email)}>
              {member.name.split(" ")[0]}
            </button>
          ))}
        </div>
        <div className="filter-group" role="group" aria-label="Filter by action">
          <span className="label">Action</span>
          <button type="button" className="pill" aria-pressed={action === ""} onClick={() => setAction("")}>All</button>
          {AUDIT_ACTIONS.map((item) => (
            <button key={item} type="button" className="pill" aria-pressed={action === item} onClick={() => setAction(action === item ? "" : item)}>
              {AUDIT_LABELS[item]}
            </button>
          ))}
        </div>
        <p className="quiet">{rows.length} event{rows.length === 1 ? "" : "s"}</p>
        <ul className="activity audit-feed">
          {rows.map((entry) => (
            <li key={entry.id}>
              <time dateTime={entry.at}>{formatWhen(new Date(entry.at), today)}</time>
              <p>
                <span className="badge badge-idle">{AUDIT_LABELS[entry.action]}</span>{" "}
                <strong>{entry.actorName}</strong>
              </p>
              <p>
                {entry.dealId ? <Link href={`/crm/deals/${entry.dealId}`}>{entry.summary}</Link> : entry.summary}
              </p>
              {entry.oldValue || entry.newValue ? (
                <p className="change-values">
                  <span>{entry.oldValue || "—"}</span>
                  <span aria-hidden="true">→</span>
                  <span>{entry.newValue || "—"}</span>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
        {rows.length === 0 ? <p className="empty">Nothing matches those filters.</p> : null}
      </section>
    </div>
  );
}
