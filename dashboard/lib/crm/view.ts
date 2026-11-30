import { daysSince, formatMoney } from "./format";
import { followUpStatus, isOpenStage, isStaleQuote, pipelineKpis, stageLabelWeight } from "./status";
import type { Company, Contact, CrmDb, Deal, FollowUpStatus, TeamMember } from "./types";

export type DealView = Deal & {
  companyName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  ownerName: string;
  assigneeName: string;
  assigneeEmail: string;
  status: FollowUpStatus;
  stale: boolean;
  staleDays: number;
  weightLabel: string;
};

export function memberName(team: TeamMember[], email: string | undefined): string {
  if (!email) return "Unassigned";
  return team.find((person) => person.email === email)?.name || email;
}

export function presentDeal(db: CrmDb, deal: Deal, today: string): DealView {
  const company = db.companies.find((item) => item.id === deal.companyId);
  const contact = db.contacts.find((item) => item.id === deal.contactId);
  const assigneeEmail = deal.followUpAssigneeEmail || deal.ownerEmail;
  return {
    ...deal,
    companyName: company?.name || "Unknown company",
    contactName: contact?.name || "No contact",
    contactEmail: contact?.email || "",
    contactPhone: contact?.phone || "",
    ownerName: memberName(db.team, deal.ownerEmail),
    assigneeName: memberName(db.team, assigneeEmail),
    assigneeEmail,
    status: followUpStatus(deal, today),
    stale: isStaleQuote(deal, today),
    staleDays: daysSince(deal.lastActivityAt, today),
    weightLabel: stageLabelWeight(deal.stage),
  };
}

export function presentDeals(db: CrmDb, today: string): DealView[] {
  return db.deals.map((deal) => presentDeal(db, deal, today));
}

export function companySummary(db: CrmDb, company: Company, today: string) {
  const deals = db.deals.filter((deal) => deal.companyId === company.id);
  const contacts = db.contacts.filter((contact) => contact.companyId === company.id);
  const open = deals.filter((deal) => isOpenStage(deal.stage));
  const won = deals.filter((deal) => deal.stage === "Won");
  const past = deals.filter((deal) => deal.stage === "Won" || deal.stage === "Lost" || deal.eventStart < today);
  const total = deals.reduce((sum, deal) => sum + deal.value, 0);
  return {
    company,
    contacts,
    deals: deals.map((deal) => presentDeal(db, deal, today)),
    openCount: open.length,
    wonCount: won.length,
    pastCount: past.length,
    total,
    totalLabel: formatMoney(total),
    openLabel: formatMoney(open.reduce((sum, deal) => sum + deal.value, 0)),
  };
}

export function contactSummary(db: CrmDb, contact: Contact, today: string) {
  const deals = db.deals.filter((deal) => deal.contactId === contact.id);
  const company = db.companies.find((item) => item.id === contact.companyId);
  return {
    contact,
    companyName: company?.name || "Unknown company",
    deals: deals.map((deal) => presentDeal(db, deal, today)),
    totalLabel: formatMoney(deals.reduce((sum, deal) => sum + deal.value, 0)),
    openCount: deals.filter((deal) => isOpenStage(deal.stage)).length,
  };
}

export function snapshot(db: CrmDb, today: string) {
  return {
    today,
    kpis: pipelineKpis(db.deals, today),
    companies: db.companies,
    contacts: db.contacts,
    team: db.team,
    deals: presentDeals(db, today),
  };
}
