import Link from "next/link";
import CrmFrame from "../../../components/crm/CrmFrame";
import { formatMoney, phoneHref, phoneLabel } from "../../../lib/crm/format";
import { requireCrmPage } from "../../../lib/crm/guard";
import { companySummary, contactSummary } from "../../../lib/crm/view";

export const dynamic = "force-dynamic";

export default async function CompaniesPage() {
  const { session, db, today } = await requireCrmPage();
  const companies = [...db.companies].sort((a, b) => a.name.localeCompare(b.name));
  const people = [...db.contacts].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <CrmFrame session={session} current="companies">
      <div className="directory">
        <section className="card">
          <header>
            <h2>Companies</h2>
            <p>Venues and clients, with the deals and value tied to each one.</p>
          </header>
          <div className="table-wrap">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Open</th>
                  <th>Won</th>
                  <th>Open value</th>
                  <th>Total value</th>
                </tr>
              </thead>
              <tbody>
                {companies.map((company) => {
                  const row = companySummary(db, company, today);
                  return (
                    <tr key={company.id}>
                      <td data-label="Company">
                        <Link href={`/crm/companies/${company.id}`}>{company.name}</Link>
                        <p className="quiet">{company.city}</p>
                      </td>
                      <td data-label="Open">{row.openCount}</td>
                      <td data-label="Won">{row.wonCount}</td>
                      <td data-label="Open value">{row.openLabel}</td>
                      <td data-label="Total value">{row.totalLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <header>
            <h2>Contacts</h2>
            <p>People on those accounts, and the work attached to them.</p>
          </header>
          <div className="table-wrap">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Company</th>
                  <th>Phone</th>
                  <th>Open deals</th>
                  <th>Total value</th>
                </tr>
              </thead>
              <tbody>
                {people.map((contact) => {
                  const row = contactSummary(db, contact, today);
                  const href = phoneHref(contact.phone);
                  return (
                    <tr key={contact.id}>
                      <td data-label="Name">
                        <strong>{contact.name}</strong>
                        <p className="quiet">{contact.title}</p>
                        {contact.email ? <p className="quiet"><a href={`mailto:${contact.email}`}>{contact.email}</a></p> : null}
                      </td>
                      <td data-label="Company"><Link href={`/crm/companies/${contact.companyId}`}>{row.companyName}</Link></td>
                      <td data-label="Phone">{href ? <a href={href}>{phoneLabel(contact.phone)}</a> : "—"}</td>
                      <td data-label="Open deals">{row.openCount}</td>
                      <td data-label="Total value">{row.totalLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {people.length === 0 ? <p className="empty">No contacts yet.</p> : null}
        </section>
        <p className="quiet">Combined directory value {formatMoney(db.deals.reduce((sum, deal) => sum + deal.value, 0))}.</p>
      </div>
    </CrmFrame>
  );
}
