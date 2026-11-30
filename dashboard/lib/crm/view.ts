import { daysSince, formatMoney } from "./format";
import { compareBlankLast, compareNumber, compareText, type SortState } from "./sort";
import { followUpStatus, isOpenStage, isStaleQuote, pipelineKpis, stageLabelWeight } from "./status";
import { FOLLOW_UP_STATUSES, STAGES, type Company, type Contact, type CrmDb, type Deal, type FollowUpStatus, type TeamMember } from "./types";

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

export type SalesManager = {
  email: string;
  name: string;
  also: { email: string; name: string }[];
};

const UNASSIGNED: SalesManager = { email: "", name: "Unassigned", also: [] };

/**
 * Companies do not store an owner. The sales manager is the deal owner with the
 * most open pipeline value. Closed deals are used only when nothing is open.
 * Ties go to the most recently updated deal, then the owner's name.
 */
export function companySalesManager(db: CrmDb, companyId: string): SalesManager {
  const deals = db.deals.filter((deal) => deal.companyId === companyId);
  const open = deals.filter((deal) => isOpenStage(deal.stage));
  return rankOwners(open.length > 0 ? open : deals, db.team);
}

function rankOwners(deals: Deal[], team: TeamMember[]): SalesManager {
  const totals = new Map<string, { value: number; updatedAt: string }>();
  for (const deal of deals) {
    const row = totals.get(deal.ownerEmail) ?? { value: 0, updatedAt: "" };
    row.value += deal.value;
    if (deal.updatedAt > row.updatedAt) row.updatedAt = deal.updatedAt;
    totals.set(deal.ownerEmail, row);
  }
  const ranked = [...totals.entries()].sort((a, b) => {
    if (b[1].value !== a[1].value) return b[1].value - a[1].value;
    if (a[1].updatedAt !== b[1].updatedAt) return b[1].updatedAt.localeCompare(a[1].updatedAt);
    return memberName(team, a[0]).localeCompare(memberName(team, b[0]), undefined, { sensitivity: "base" });
  });
  const primary = ranked[0];
  if (!primary) return UNASSIGNED;
  const [email] = primary;
  const also = ranked
    .slice(1)
    .map(([other]) => ({ email: other, name: memberName(team, other) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return { email, name: memberName(team, email), also };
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
  const openValue = open.reduce((sum, deal) => sum + deal.value, 0);
  return {
    company,
    contacts,
    deals: deals.map((deal) => presentDeal(db, deal, today)),
    openCount: open.length,
    wonCount: won.length,
    pastCount: past.length,
    total,
    openValue,
    totalLabel: formatMoney(total),
    openLabel: formatMoney(openValue),
    salesManager: companySalesManager(db, company.id),
  };
}

export function contactSummary(db: CrmDb, contact: Contact, today: string) {
  const deals = db.deals.filter((deal) => deal.contactId === contact.id);
  const company = db.companies.find((item) => item.id === contact.companyId);
  const total = deals.reduce((sum, deal) => sum + deal.value, 0);
  return {
    contact,
    companyName: company?.name || "Unknown company",
    deals: deals.map((deal) => presentDeal(db, deal, today)),
    total,
    totalLabel: formatMoney(total),
    openCount: deals.filter((deal) => isOpenStage(deal.stage)).length,
  };
}

export type DealSortKey = "event" | "status" | "stage" | "value" | "followUp" | "owner" | "source";

export function sortDeals(deals: DealView[], sort: SortState<DealSortKey> | null): DealView[] {
  if (!sort) return deals;
  return deals
    .map((deal, index) => ({ deal, index }))
    .sort((a, b) => compareDealView(a.deal, b.deal, sort) || a.index - b.index)
    .map((item) => item.deal);
}

function compareDealView(a: DealView, b: DealView, sort: SortState<DealSortKey>): number {
  switch (sort.key) {
    case "event":
      return compareText(a.eventName, b.eventName, sort.dir) || compareText(a.companyName, b.companyName, "asc");
    case "status":
      return compareNumber(FOLLOW_UP_STATUSES.indexOf(a.status), FOLLOW_UP_STATUSES.indexOf(b.status), sort.dir);
    case "stage":
      return compareNumber(STAGES.indexOf(a.stage), STAGES.indexOf(b.stage), sort.dir);
    case "value":
      return compareNumber(a.value, b.value, sort.dir);
    case "followUp":
      return compareBlankLast(a.followUpDate ?? "", b.followUpDate ?? "", sort.dir);
    case "owner":
      return compareText(a.ownerName, b.ownerName, sort.dir);
    case "source":
      return compareText(a.source, b.source, sort.dir);
  }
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
