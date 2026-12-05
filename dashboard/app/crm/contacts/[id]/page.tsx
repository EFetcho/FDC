import Link from "next/link";
import { notFound } from "next/navigation";
import Badge from "../../../../components/crm/Badge";
import ContactForm from "../../../../components/crm/ContactForm";
import CrmFrame from "../../../../components/crm/CrmFrame";
import { formatBirthday } from "../../../../lib/crm/birthday";
import { formatEventWhen, phoneHref, phoneLabel } from "../../../../lib/crm/format";
import { requireCrmPage } from "../../../../lib/crm/guard";
import { contactSummary } from "../../../../lib/crm/view";

export const dynamic = "force-dynamic";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, db, today } = await requireCrmPage();
  const contact = db.contacts.find((item) => item.id === id);
  if (!contact) notFound();
  const row = contactSummary(db, contact, today);
  const href = phoneHref(contact.phone);
  return (
    <CrmFrame session={session} current="companies">
      <section className="card">
        <header>
          <p className="quiet"><Link href="/crm/companies">Companies</Link></p>
          <h2>{contact.name}</h2>
          <p>
            <Link href={`/crm/companies/${contact.companyId}`}>{row.companyName}</Link>
            {contact.title ? ` · ${contact.title}` : ""}
          </p>
          <p>
            <span className="quiet">Birthday</span>
            {" · "}
            {contact.birthday ? formatBirthday(contact.birthday, "long") : <span className="quiet">not on file</span>}
          </p>
          <p className="quiet">
            {contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : "No email"}
            {href ? " · " : ""}
            {href ? <a href={href}>{phoneLabel(contact.phone)}</a> : null}
          </p>
          <p className="quiet">{row.openCount} open · {row.totalLabel} total</p>
        </header>
        <ContactForm
          contact={contact}
          companies={db.companies.map((company) => ({ id: company.id, name: company.name }))}
        />
        <h3>Deals</h3>
        {row.deals.length === 0 ? <p className="empty">No deals for this contact.</p> : (
          <ul className="activity">
            {row.deals.map((deal) => (
              <li key={deal.id}>
                <Link href={`/crm/deals/${deal.id}`}>{deal.eventName}</Link>
                <p className="quiet">{deal.stage} · {formatEventWhen(deal.eventStart, deal.eventEnd)} · {deal.venue}</p>
                <Badge status={deal.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </CrmFrame>
  );
}
