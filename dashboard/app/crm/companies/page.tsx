import CompaniesDirectory from "../../../components/crm/CompaniesDirectory";
import CrmFrame from "../../../components/crm/CrmFrame";
import { birthdaySortKey, formatBirthday } from "../../../lib/crm/birthday";
import { formatMoney, phoneHref, phoneLabel } from "../../../lib/crm/format";
import { requireCrmPage } from "../../../lib/crm/guard";
import { companySummary, contactSummary } from "../../../lib/crm/view";

export const dynamic = "force-dynamic";

export default async function CompaniesPage() {
  const { session, db, today } = await requireCrmPage();
  const companies = db.companies.map((company) => {
    const row = companySummary(db, company, today);
    return {
      id: company.id,
      name: company.name,
      city: company.city,
      openCount: row.openCount,
      wonCount: row.wonCount,
      openValue: row.openValue,
      totalValue: row.total,
      openLabel: row.openLabel,
      totalLabel: row.totalLabel,
      salesManagerEmail: row.salesManager.email,
      salesManagerName: row.salesManager.name,
      salesManagerAlso: row.salesManager.also.map((person) => person.name),
    };
  });
  const contacts = db.contacts.map((contact) => {
    const row = contactSummary(db, contact, today);
    return {
      id: contact.id,
      name: contact.name,
      title: contact.title ?? "",
      email: contact.email,
      phoneLabel: phoneLabel(contact.phone),
      phoneHref: phoneHref(contact.phone) ?? "",
      companyId: contact.companyId,
      companyName: row.companyName,
      birthdayLabel: contact.birthday ? formatBirthday(contact.birthday) : "",
      birthdaySort: birthdaySortKey(contact.birthday),
      openCount: row.openCount,
      totalValue: row.total,
      totalLabel: row.totalLabel,
    };
  });
  const totalLabel = formatMoney(db.deals.reduce((sum, deal) => sum + deal.value, 0));
  const team = db.team.map((person) => ({ email: person.email, name: person.name }));
  return (
    <CrmFrame session={session} current="companies">
      <CompaniesDirectory companies={companies} contacts={contacts} team={team} totalLabel={totalLabel} />
    </CrmFrame>
  );
}
