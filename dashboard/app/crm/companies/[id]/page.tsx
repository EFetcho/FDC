import Link from "next/link";
import { notFound } from "next/navigation";
import Badge from "../../../../components/crm/Badge";
import ContactForm from "../../../../components/crm/ContactForm";
import CrmFrame from "../../../../components/crm/CrmFrame";
import { formatBirthday } from "../../../../lib/crm/birthday";
import { formatEventWhen, phoneHref, phoneLabel } from "../../../../lib/crm/format";
import { requireCrmPage } from "../../../../lib/crm/guard";
import { companySummary } from "../../../../lib/crm/view";

export const dynamic = "force-dynamic";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, db, today } = await requireCrmPage();
  const company = db.companies.find((item) => item.id === id);
  if (!company) notFound();
  const row = companySummary(db, company, today);
  const past = row.deals.filter((deal) => deal.stage === "Won" || deal.stage === "Lost" || deal.eventStart < today);
  const open = row.deals.filter((deal) => deal.stage !== "Won" && deal.stage !== "Lost");
  return (
    <CrmFrame session={session} current="companies">
      <section className="card">
        <header>
          <p className="quiet"><Link href="/crm/companies">Companies</Link></p>
          <h2>{company.name}</h2>
          <p>{company.city}{company.website ? <> · <a href={company.website}>{company.website.replace(/^https?:\/\//, "")}</a></> : null}</p>
          <p>Sales manager: <strong>{row.salesManager.name}</strong>{row.salesManager.also.length > 0 ? <span className="quiet"> · Also {row.salesManager.also.map((person) => person.name).join(", ")}</span> : null}</p>
          <p className="quiet">{row.openCount} open · {row.wonCount} won · {row.openLabel} open · {row.totalLabel} total</p>
        </header>
        <h3>Contacts</h3>
        <ul className="activity">
          {row.contacts.map((contact) => {
            const href = phoneHref(contact.phone);
            const details = [
              contact.title ? <span key="title">{contact.title}</span> : null,
              contact.email ? <span key="email">{contact.email}</span> : null,
              href ? <a key="phone" href={href}>{phoneLabel(contact.phone)}</a> : null,
              contact.birthday ? <span key="birthday">Birthday {formatBirthday(contact.birthday, "long")}</span> : null,
            ].filter((part) => part != null);
            return (
              <li key={contact.id}>
                <Link href={`/crm/contacts/${contact.id}`}><strong>{contact.name}</strong></Link>
                {details.length > 0 ? (
                  <p className="quiet">
                    {details.map((part, index) => (
                      <span key={index}>{index > 0 ? " · " : null}{part}</span>
                    ))}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        <ContactForm companies={[{ id: company.id, name: company.name }]} companyId={company.id} />
        <h3>Open deals</h3>
        <DealList deals={open} empty="No open deals." />
        <h3>Past events</h3>
        <DealList deals={past} empty="No past events yet." />
      </section>
    </CrmFrame>
  );
}

function DealList({ deals, empty }: { deals: { id: string; eventName: string; stage: string; status: "Overdue" | "Due Today" | "On Track" | "Snoozed / Future" | "Inactive"; eventStart: string; eventEnd?: string; venue: string; value: number }[]; empty: string }) {
  if (deals.length === 0) return <p className="empty">{empty}</p>;
  return (
    <ul className="activity">
      {deals.map((deal) => (
        <li key={deal.id}>
          <Link href={`/crm/deals/${deal.id}`}>{deal.eventName}</Link>
          <p className="quiet">{deal.stage} · {formatEventWhen(deal.eventStart, deal.eventEnd)} · {deal.venue}</p>
          <Badge status={deal.status} />
        </li>
      ))}
    </ul>
  );
}
