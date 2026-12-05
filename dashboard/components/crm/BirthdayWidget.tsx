"use client";

import Link from "next/link";
import { useMemo } from "react";
import { formatBirthdayDate, formatMonthDay, upcomingBirthdays } from "../../lib/crm/birthday";
import type { Company, Contact } from "../../lib/crm/types";

export default function BirthdayWidget({
  contacts,
  companies,
  today,
}: {
  contacts: Contact[];
  companies: Company[];
  today: string;
}) {
  const rows = useMemo(() => upcomingBirthdays(contacts, companies, today), [contacts, companies, today]);
  return (
    <section className="card birthday-widget" aria-labelledby="upcoming-birthdays">
      <header>
        <h2 id="upcoming-birthdays">Upcoming birthdays (next 7 days)</h2>
      </header>
      {rows.length === 0 ? (
        <p className="empty">No birthdays in the next 7 days.</p>
      ) : (
        <ul>
          {rows.map((row) => {
            const isToday = row.daysAway === 0;
            return (
              <li key={row.contactId} className={isToday ? "is-today" : undefined} aria-current={isToday ? "date" : undefined}>
                <span className="birthday-when">{isToday ? `Today · ${formatMonthDay(row.date)}` : formatBirthdayDate(row.date)}</span>
                <Link href={`/crm/contacts/${row.contactId}`} className="birthday-name">{row.name}</Link>
                <span className="quiet">{row.companyName}</span>
                {row.birthday.year ? <span className="quiet">Born {row.birthday.year}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
