import { formatMoney } from "./format";
import { wonApprovalSuffix } from "./slack";
import type { Actor, AuditAction, AuditEntry, CrmDb, Deal } from "./types";

const RECENT_MS = 30 * 24 * 60 * 60 * 1000;
const ACTIVE_GAP_MS = 2 * 60 * 1000;

export const AUDIT_LABELS: Record<AuditAction, string> = {
  "deal.created": "Deal created",
  "deal.stage": "Stage",
  "deal.followup": "Follow-up",
  "deal.value": "Value",
  "deal.updated": "Deal updated",
  "deal.note": "Note",
  "deal.email": "Email",
  "deal.call": "Call",
  "team.role": "Role",
  "team.slack": "Slack ID",
  "session.signin": "Sign-in",
};

export function ensureCrmLists(db: CrmDb): void {
  if (!Array.isArray(db.audit)) db.audit = [];
  if (!Array.isArray(db.presence)) db.presence = [];
}

export function recordAudit(db: CrmDb, input: Omit<AuditEntry, "id"> & { id?: string }): AuditEntry {
  ensureCrmLists(db);
  const entry: AuditEntry = {
    id: input.id ?? `audit-${crypto.randomUUID().slice(0, 8)}`,
    at: input.at,
    actorEmail: input.actorEmail.toLowerCase(),
    actorName: input.actorName,
    action: input.action,
    summary: input.summary.slice(0, 500),
    dealId: input.dealId,
    dealName: input.dealName,
    field: input.field,
    oldValue: input.oldValue,
    newValue: input.newValue,
  };
  db.audit.unshift(entry);
  if (db.audit.length > 500) db.audit.length = 500;
  return entry;
}

export function markPresence(
  db: CrmDb,
  person: { email: string; name: string },
  kind: "signin" | "active",
  now = new Date(),
): boolean {
  ensureCrmLists(db);
  const email = person.email.toLowerCase();
  const stamp = now.toISOString();
  let row = db.presence.find((item) => item.email === email);
  if (!row) {
    row = { email, name: person.name || email, lastActiveAt: stamp };
    if (kind === "signin") row.lastSignInAt = stamp;
    db.presence.push(row);
    return true;
  }
  if (kind === "active" && row.lastActiveAt) {
    const age = now.getTime() - new Date(row.lastActiveAt).getTime();
    if (Number.isFinite(age) && age >= 0 && age < ACTIVE_GAP_MS) return false;
  }
  if (person.name) row.name = person.name;
  row.lastActiveAt = stamp;
  if (kind === "signin") row.lastSignInAt = stamp;
  return true;
}

export function recentActionCount(audit: AuditEntry[], email: string, now = new Date()): number {
  const cutoff = now.getTime() - RECENT_MS;
  const normalized = email.toLowerCase();
  return audit.filter((entry) => entry.actorEmail === normalized && new Date(entry.at).getTime() >= cutoff).length;
}

type BeforeDeal = {
  eventName: string;
  companyName: string;
  contactName: string;
  ownerEmail: string;
  venue: string;
  eventStart: string;
  eventEnd: string;
  guestCount: number;
  value: number;
  repeatClient: boolean;
  lassoUrl: string;
  source: string;
  stage: string;
  wonVia: string;
  followUpDate: string;
  followUpNote: string;
};

export function snapshotDeal(db: CrmDb, deal: Deal): BeforeDeal {
  const company = db.companies.find((item) => item.id === deal.companyId);
  const contact = db.contacts.find((item) => item.id === deal.contactId);
  return {
    eventName: deal.eventName,
    companyName: company?.name ?? deal.companyId,
    contactName: contact?.name ?? deal.contactId,
    ownerEmail: deal.ownerEmail,
    venue: deal.venue,
    eventStart: deal.eventStart,
    eventEnd: deal.eventEnd ?? "",
    guestCount: deal.guestCount,
    value: deal.value,
    repeatClient: deal.repeatClient,
    lassoUrl: deal.lassoUrl,
    source: deal.source,
    stage: deal.stage,
    wonVia: deal.wonVia ?? "",
    followUpDate: deal.followUpDate ?? "",
    followUpNote: deal.followUpNote ?? "",
  };
}

function stageAuditValue(deal: Deal): string {
  if (deal.stage === "Lost" && deal.lostReason) return `${deal.stage} (${deal.lostReason})`;
  if (deal.stage === "Won") {
    const suffix = wonApprovalSuffix(deal.wonVia);
    if (suffix) return `Won ${suffix}`;
  }
  return deal.stage;
}

export function auditDealDiff(db: CrmDb, deal: Deal, before: BeforeDeal, actor: Actor, now = new Date()): void {
  const at = now.toISOString();
  const base = { at, actorEmail: actor.email, actorName: actor.name, dealId: deal.id, dealName: deal.eventName };
  if (before.stage !== deal.stage) {
    const next = stageAuditValue(deal);
    recordAudit(db, {
      ...base,
      action: "deal.stage",
      field: "stage",
      oldValue: before.stage,
      newValue: next,
      summary: `Moved ${deal.eventName} from ${before.stage} to ${next}.`,
    });
  }
  if (before.value !== deal.value) {
    recordAudit(db, {
      ...base,
      action: "deal.value",
      field: "value",
      oldValue: formatMoney(before.value),
      newValue: formatMoney(deal.value),
      summary: `Estimated value on ${deal.eventName}: ${formatMoney(before.value)} → ${formatMoney(deal.value)}.`,
    });
  }
  const followUpDate = deal.followUpDate ?? "";
  if (before.followUpDate !== followUpDate) {
    recordAudit(db, {
      ...base,
      action: "deal.followup",
      field: "followUpDate",
      oldValue: before.followUpDate || "None",
      newValue: followUpDate || "None",
      summary: `Follow-up on ${deal.eventName}: ${before.followUpDate || "none"} → ${followUpDate || "cleared"}.`,
    });
  }
  const company = db.companies.find((item) => item.id === deal.companyId);
  const contact = db.contacts.find((item) => item.id === deal.contactId);
  const fields: Array<[string, string, string]> = [
    ["eventName", before.eventName, deal.eventName],
    ["company", before.companyName, company?.name ?? ""],
    ["contact", before.contactName, contact?.name ?? ""],
    ["owner", before.ownerEmail, deal.ownerEmail],
    ["venue", before.venue, deal.venue],
    ["eventStart", before.eventStart, deal.eventStart],
    ["eventEnd", before.eventEnd, deal.eventEnd ?? ""],
    ["guestCount", String(before.guestCount), String(deal.guestCount)],
    ["repeatClient", before.repeatClient ? "Yes" : "No", deal.repeatClient ? "Yes" : "No"],
    ["lassoUrl", before.lassoUrl || "None", deal.lassoUrl || "None"],
    ["source", before.source, deal.source],
    ["wonVia", before.wonVia || "None", deal.wonVia || "None"],
    ["followUpNote", before.followUpNote || "None", deal.followUpNote || "None"],
  ];
  for (const [field, oldValue, newValue] of fields) {
    if (oldValue === newValue) continue;
    recordAudit(db, {
      ...base,
      action: "deal.updated",
      field,
      oldValue,
      newValue,
      summary:
        field === "wonVia"
          ? `Won approval source on ${deal.eventName}: ${oldValue} → ${newValue}.`
          : `Updated ${field} on ${deal.eventName}.`,
    });
  }
}
