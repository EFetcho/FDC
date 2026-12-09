import { dateKey, formatDayLabel } from "../time";
import { UserFacingError } from "../errors";
import { adminEmails } from "./access";
import { auditDealDiff, recordAudit, snapshotDeal } from "./audit";
import { formatMoney } from "./format";
import { birthdayIssue, isBirthday, parseBirthdayParts } from "./birthday";
import { estimatedValueIssue, roundEstimatedValue } from "./money";
import { rebookDate } from "./status";
import { canonicalWonVia, wonApprovalSuffix } from "./slack";
import type { Actor, ActivityKind, Birthday, Company, Contact, CrmDb, Deal, LeadSource, LostReason, Stage, TeamMember, WonVia } from "./types";
import { LEAD_SOURCES, LOST_REASONS, STAGES } from "./types";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type DealPatch = {
  eventName?: string;
  companyId?: string;
  contactId?: string;
  ownerEmail?: string;
  stage?: Stage;
  eventStart?: string;
  eventEnd?: string | null;
  venue?: string;
  guestCount?: number;
  value?: number;
  repeatClient?: boolean;
  lassoUrl?: string;
  source?: LeadSource;
  lostReason?: LostReason | null;
  lostNote?: string;
  followUpDate?: string | null;
  followUpNote?: string;
  followUpAssigneeEmail?: string | null;
  rebookMonths?: 9 | 10;
  wonVia?: WonVia | null;
};

export type NewDealInput = {
  eventName: string;
  companyId?: string;
  companyName?: string;
  contactId?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactTitle?: string;
  contactBirthday?: Birthday | null;
  ownerEmail?: string;
  stage?: Stage;
  eventStart: string;
  eventEnd?: string;
  venue?: string;
  guestCount?: number;
  value?: number;
  repeatClient?: boolean;
  lassoUrl?: string;
  source?: LeadSource;
  followUpDate?: string;
  followUpNote?: string;
  wonVia?: WonVia;
};

export type TouchInput = {
  kind: "note" | "email" | "call";
  text: string;
};

function has(patch: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(patch, key);
}

function clean(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanedPhone(value: string | undefined): string {
  return (value ?? "").replace(/[^\d+]/g, "").slice(0, 20);
}

function copyBirthday(value: unknown): Birthday {
  if (!isBirthday(value)) {
    throw new UserFacingError(birthdayIssue(value) || "A birthday needs a month and a day. The year is optional.");
  }
  const birthday: Birthday = { month: value.month, day: value.day };
  if (value.year != null) birthday.year = value.year;
  return birthday;
}

function readContactBirthday(body: Record<string, unknown>): Birthday | null | undefined {
  if ("birthday" in body) {
    if (body.birthday == null || body.birthday === "") return null;
    return copyBirthday(body.birthday);
  }
  if ("birthdayMonth" in body || "birthdayDay" in body || "birthdayYear" in body) {
    const parsed = parseBirthdayParts(body.birthdayMonth, body.birthdayDay, body.birthdayYear);
    if (parsed.issue) throw new UserFacingError(parsed.issue);
    return parsed.birthday ? copyBirthday(parsed.birthday) : null;
  }
  return undefined;
}

function requireDate(value: string, label: string): string {
  if (!DATE.test(value)) throw new UserFacingError(`${label} needs a real date.`);
  return value;
}

function approvalVia(value: WonVia | null | undefined): WonVia | undefined {
  if (value == null) return undefined;
  const via = canonicalWonVia(value);
  if (!via) throw new UserFacingError("Approval source must be lasso or email.");
  return via;
}

function readWonVia(body: Record<string, unknown>): WonVia | null | undefined {
  if (!("wonVia" in body)) return undefined;
  if (body.wonVia == null || body.wonVia === "") return null;
  const via = canonicalWonVia(body.wonVia);
  if (!via) throw new UserFacingError("Approval source must be lasso or email.");
  return via;
}

function requireEstimatedValue(value: number): number {
  const issue = estimatedValueIssue(value);
  if (issue) throw new UserFacingError(issue);
  return roundEstimatedValue(value);
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function pushActivity(deal: Deal, kind: ActivityKind, text: string, actor: Actor, now: Date): void {
  deal.activities.push({
    id: newId("act"),
    at: now.toISOString(),
    kind,
    text: text.slice(0, 2000),
    by: actor.email,
  });
  if (deal.activities.length > 200) deal.activities.splice(0, deal.activities.length - 200);
  deal.lastActivityAt = now.toISOString();
  deal.updatedAt = now.toISOString();
}

function findDeal(db: CrmDb, id: string): Deal {
  const deal = db.deals.find((item) => item.id === id);
  if (!deal) throw new UserFacingError("That deal is not in the pipeline.", 404);
  return deal;
}

export function applyDealPatch(db: CrmDb, id: string, patch: DealPatch, actor: Actor, now = new Date()): Deal {
  const deal = findDeal(db, id);
  if (has(patch, "wonVia")) approvalVia(patch.wonVia);
  const today = dateKey(now);
  const before = snapshotDeal(db, deal);
  const notes: string[] = [];

  if (has(patch, "eventName") && patch.eventName !== undefined) {
    const name = clean(patch.eventName, 140);
    if (!name) throw new UserFacingError("The event needs a name.");
    if (name !== deal.eventName) {
      deal.eventName = name;
      notes.push("Updated the event name.");
    }
  }
  if (has(patch, "companyId") && patch.companyId && patch.companyId !== deal.companyId) {
    if (!db.companies.some((company) => company.id === patch.companyId)) {
      throw new UserFacingError("Pick a company from the directory.");
    }
    deal.companyId = patch.companyId;
    notes.push("Moved the deal to another company.");
  }
  if (has(patch, "contactId") && patch.contactId && patch.contactId !== deal.contactId) {
    const contact = db.contacts.find((item) => item.id === patch.contactId);
    if (!contact || contact.companyId !== deal.companyId) throw new UserFacingError("That contact is not on this company.");
    deal.contactId = patch.contactId;
    notes.push("Updated the contact.");
  }
  if (has(patch, "ownerEmail") && patch.ownerEmail) {
    const owner = patch.ownerEmail.toLowerCase();
    if (!db.team.some((person) => person.email === owner)) throw new UserFacingError("Assign the deal to someone on the team.");
    if (owner !== deal.ownerEmail) {
      deal.ownerEmail = owner;
      notes.push("Changed the owner.");
    }
  }
  if (has(patch, "venue") && patch.venue !== undefined) {
    const venue = clean(patch.venue, 160);
    if (venue !== deal.venue) {
      deal.venue = venue;
      notes.push("Updated the venue.");
    }
  }
  if (has(patch, "eventStart") && patch.eventStart) {
    const eventStart = requireDate(patch.eventStart, "The event date");
    if (eventStart !== deal.eventStart) {
      deal.eventStart = eventStart;
      notes.push("Updated the event date.");
    }
  }
  if (has(patch, "eventEnd")) {
    const eventEnd = patch.eventEnd ? requireDate(patch.eventEnd, "The event end date") : undefined;
    if (eventEnd !== deal.eventEnd) {
      deal.eventEnd = eventEnd;
      notes.push("Updated the event end date.");
    }
  }
  if (deal.eventEnd && deal.eventEnd < deal.eventStart) {
    throw new UserFacingError("The event end date is before the start date.");
  }
  if (has(patch, "guestCount") && patch.guestCount !== undefined) {
    if (!Number.isFinite(patch.guestCount) || patch.guestCount < 0) throw new UserFacingError("Guest count needs to be a number.");
    const guestCount = Math.round(patch.guestCount);
    if (guestCount !== deal.guestCount) {
      deal.guestCount = guestCount;
      notes.push("Updated the guest count.");
    }
  }
  if (has(patch, "value") && patch.value !== undefined) {
    const value = requireEstimatedValue(patch.value);
    if (value !== deal.value) {
      deal.value = value;
      notes.push("Updated the estimated value.");
    }
  }
  if (has(patch, "repeatClient") && patch.repeatClient !== undefined && Boolean(patch.repeatClient) !== deal.repeatClient) {
    deal.repeatClient = Boolean(patch.repeatClient);
    notes.push(deal.repeatClient ? "Marked as a repeat client." : "Cleared the repeat-client flag.");
  }
  if (has(patch, "lassoUrl") && patch.lassoUrl !== undefined) {
    const url = patch.lassoUrl.trim();
    if (url && !/^https?:\/\//i.test(url)) throw new UserFacingError("The Lasso quote link should start with https://.");
    const lassoUrl = url.slice(0, 400);
    if (lassoUrl !== deal.lassoUrl) {
      deal.lassoUrl = lassoUrl;
      notes.push(lassoUrl ? "Updated the Lasso quote link." : "Removed the Lasso quote link.");
    }
  }
  if (has(patch, "source") && patch.source) {
    if (!LEAD_SOURCES.includes(patch.source)) throw new UserFacingError("Pick a lead source.");
    if (patch.source !== deal.source) {
      deal.source = patch.source;
      notes.push("Updated the lead source.");
    }
  }
  if (has(patch, "lostNote") && patch.lostNote !== undefined) {
    const lostNote = clean(patch.lostNote, 500);
    if (lostNote !== (deal.lostNote ?? "")) {
      deal.lostNote = lostNote;
      notes.push("Updated the lost note.");
    }
  }

  let followTouched = false;
  if (patch.rebookMonths === 9 || patch.rebookMonths === 10) {
    deal.followUpDate = rebookDate(today, patch.rebookMonths);
    deal.followUpNote = "Pitch next year's event — annual rebooking.";
    if (!deal.followUpAssigneeEmail) deal.followUpAssigneeEmail = deal.ownerEmail;
    followTouched = true;
    notes.push(`Set a ${patch.rebookMonths}-month rebooking reminder for ${formatDayLabel(deal.followUpDate, today)}.`);
  }
  if (has(patch, "followUpDate")) {
    if (!patch.followUpDate) deal.followUpDate = undefined;
    else deal.followUpDate = requireDate(patch.followUpDate, "The follow-up");
    followTouched = true;
  }
  if (has(patch, "followUpNote") && patch.followUpNote !== undefined) {
    deal.followUpNote = clean(patch.followUpNote, 400);
    followTouched = true;
  }
  if (has(patch, "followUpAssigneeEmail")) {
    if (!patch.followUpAssigneeEmail) deal.followUpAssigneeEmail = undefined;
    else {
      const email = patch.followUpAssigneeEmail.toLowerCase();
      if (!db.team.some((person) => person.email === email)) throw new UserFacingError("Assign the reminder to someone on the team.");
      deal.followUpAssigneeEmail = email;
    }
    followTouched = true;
  }
  if (followTouched && patch.rebookMonths === undefined) {
    const when = deal.followUpDate ? formatDayLabel(deal.followUpDate, today) : "cleared";
    const assignee = db.team.find((person) => person.email === deal.followUpAssigneeEmail);
    notes.push(
      `Follow-up ${when}${assignee ? ` for ${assignee.name}` : ""}${deal.followUpNote ? `. ${deal.followUpNote}` : ""}.`,
    );
  }

  let stageChanged = false;
  if (has(patch, "stage") && patch.stage && patch.stage !== deal.stage) {
    if (!STAGES.includes(patch.stage)) throw new UserFacingError("That stage is not on the board.");
    if (patch.stage === "Lost") {
      const reason = has(patch, "lostReason") ? patch.lostReason : deal.lostReason;
      if (!reason || !LOST_REASONS.includes(reason)) throw new UserFacingError("Add a lost reason before moving the deal to Lost.");
      deal.lostReason = reason;
    }
    const nextVia = patch.stage === "Won" && has(patch, "wonVia") ? approvalVia(patch.wonVia) : undefined;
    const previous = deal.stage;
    deal.stage = patch.stage;
    if (patch.stage === "Won") {
      if (!deal.wonAt) deal.wonAt = today;
      if (has(patch, "wonVia")) {
        if (nextVia) deal.wonVia = nextVia;
        else delete deal.wonVia;
      }
    } else {
      deal.wonAt = undefined;
      delete deal.wonVia;
    }
    stageChanged = true;
    const suffix = patch.stage === "Won" ? wonApprovalSuffix(deal.wonVia) : "";
    notes.push(
      patch.stage === "Lost" && deal.lostReason
        ? `Moved from ${previous} to Lost (${deal.lostReason}).`
        : suffix
          ? `Moved from ${previous} to Won ${suffix}.`
          : `Moved from ${previous} to ${patch.stage}.`,
    );
  } else if (has(patch, "lostReason")) {
    if (patch.lostReason && !LOST_REASONS.includes(patch.lostReason)) throw new UserFacingError("Pick a lost reason.");
    if (deal.stage === "Lost" && !patch.lostReason) throw new UserFacingError("A lost deal keeps a reason.");
    if (patch.lostReason) deal.lostReason = patch.lostReason;
  }

  if (!stageChanged && has(patch, "wonVia")) {
    const via = approvalVia(patch.wonVia);
    if (via && deal.stage !== "Won") throw new UserFacingError("Approval source is only saved when the deal is Won.");
    const current = canonicalWonVia(deal.wonVia);
    if (via !== current || (!via && deal.wonVia)) {
      if (via) deal.wonVia = via;
      else delete deal.wonVia;
      if (deal.stage === "Won") {
        notes.push(via ? `Recorded won approval ${wonApprovalSuffix(via)}.` : "Cleared the won approval source.");
      }
    }
  }

  if (notes.length === 0) return deal;
  auditDealDiff(db, deal, before, actor, now);
  const kind: ActivityKind = followTouched && notes.length === 1 ? "followup" : notes.some((note) => note.startsWith("Moved")) ? "stage" : "note";
  pushActivity(deal, kind, notes.join(" "), actor, now);
  return deal;
}

export function createDeal(db: CrmDb, input: NewDealInput, actor: Actor, now = new Date()): { deal: Deal; company: Company; contact: Contact } {
  const eventName = clean(input.eventName ?? "", 140);
  if (!eventName) throw new UserFacingError("The event needs a name.");
  const eventStart = requireDate(input.eventStart, "The event date");
  const eventEnd = input.eventEnd ? requireDate(input.eventEnd, "The event end date") : undefined;
  if (eventEnd && eventEnd < eventStart) throw new UserFacingError("The event end date is before the start date.");
  const source = input.source && LEAD_SOURCES.includes(input.source) ? input.source : "Other";
  const stage = input.stage && STAGES.includes(input.stage) ? input.stage : "New Lead";
  if (stage === "Lost") throw new UserFacingError("New leads start before Lost. Open the deal and mark it lost there.");
  if (input.wonVia && stage !== "Won") throw new UserFacingError("Approval source is only saved when the deal is Won.");
  const wonVia = stage === "Won" ? approvalVia(input.wonVia) : undefined;
  const ownerEmail = (input.ownerEmail || actor.email).toLowerCase();
  if (!db.team.some((person) => person.email === ownerEmail)) throw new UserFacingError("Assign the deal to someone on the team.");

  let company = input.companyId ? db.companies.find((item) => item.id === input.companyId) : undefined;
  if (!company) {
    const name = clean(input.companyName ?? "", 140);
    if (!name) throw new UserFacingError("Add a company.");
    company = { id: newId("co"), name, city: "Fort Wayne, IN" };
    db.companies.push(company);
  }

  let contact = input.contactId ? db.contacts.find((item) => item.id === input.contactId) : undefined;
  if (contact && contact.companyId !== company.id) contact = undefined;
  if (!contact) {
    const name = clean(input.contactName ?? "", 120);
    const email = (input.contactEmail ?? "").trim().toLowerCase();
    if (!name) throw new UserFacingError("Add a contact name.");
    if (email && !email.includes("@")) throw new UserFacingError("The contact email looks incomplete.");
    contact = {
      id: newId("ct"),
      companyId: company.id,
      name,
      email,
      phone: cleanedPhone(input.contactPhone),
      title: clean(input.contactTitle ?? "", 80),
    };
    if (input.contactBirthday) contact.birthday = copyBirthday(input.contactBirthday);
    db.contacts.push(contact);
  }

  const value = requireEstimatedValue(Number(input.value ?? 0));
  const guests = Number(input.guestCount ?? 0);
  if (!Number.isFinite(guests) || guests < 0) throw new UserFacingError("Guest count needs to be a number.");
  const lassoUrl = (input.lassoUrl ?? "").trim();
  if (lassoUrl && !/^https?:\/\//i.test(lassoUrl)) throw new UserFacingError("The Lasso quote link should start with https://.");

  const deal: Deal = {
    id: newId("deal"),
    eventName,
    companyId: company.id,
    contactId: contact.id,
    ownerEmail,
    stage,
    eventStart,
    eventEnd,
    venue: clean(input.venue ?? company.name, 160),
    guestCount: Math.round(guests),
    value,
    repeatClient: Boolean(input.repeatClient),
    lassoUrl: lassoUrl.slice(0, 400),
    source,
    followUpDate: input.followUpDate ? requireDate(input.followUpDate, "The follow-up") : undefined,
    followUpNote: clean(input.followUpNote ?? "", 400) || undefined,
    followUpAssigneeEmail: ownerEmail,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    lastActivityAt: now.toISOString(),
    wonAt: stage === "Won" ? dateKey(now) : undefined,
    activities: [],
  };
  if (wonVia) deal.wonVia = wonVia;
  pushActivity(deal, "system", `Lead created. ${formatMoney(deal.value)} · ${deal.source}.`, actor, now);
  const approval = wonApprovalSuffix(deal.wonVia);
  recordAudit(db, {
    at: now.toISOString(),
    actorEmail: actor.email,
    actorName: actor.name,
    action: "deal.created",
    dealId: deal.id,
    dealName: deal.eventName,
    newValue: `${deal.eventName} · ${formatMoney(deal.value)}`,
    summary: approval ? `Created ${deal.eventName} for ${company.name}. Won ${approval}.` : `Created ${deal.eventName} for ${company.name}.`,
  });
  db.deals.unshift(deal);
  return { deal, company, contact };
}

export function addTouch(db: CrmDb, id: string, input: TouchInput, actor: Actor, now = new Date()): Deal {
  const deal = findDeal(db, id);
  const text = clean(input.text ?? "", 2000);
  if (!text) throw new UserFacingError("Add a note before saving the touchpoint.");
  if (input.kind !== "note" && input.kind !== "email" && input.kind !== "call") {
    throw new UserFacingError("That touchpoint type is not supported.");
  }
  pushActivity(deal, input.kind, text, actor, now);
  const action = input.kind === "email" ? "deal.email" : input.kind === "call" ? "deal.call" : "deal.note";
  recordAudit(db, {
    at: now.toISOString(),
    actorEmail: actor.email,
    actorName: actor.name,
    action,
    dealId: deal.id,
    dealName: deal.eventName,
    newValue: text.slice(0, 180),
    summary: `${input.kind === "note" ? "Note" : input.kind === "email" ? "Email" : "Call"} on ${deal.eventName}.`,
  });
  return deal;
}

export function saveTeam(db: CrmDb, incoming: TeamMember[], actor: Actor, now = new Date()): void {
  const actorEmail = actor.email.toLowerCase();
  if (!Array.isArray(incoming) || incoming.length === 0) throw new UserFacingError("The team needs at least one person.");
  const previous = db.team.map((member) => ({ ...member }));
  const next: TeamMember[] = [];
  const seen = new Set<string>();
  for (const person of incoming) {
    const email = person.email?.trim().toLowerCase() ?? "";
    if (!email || seen.has(email)) continue;
    if (!db.team.some((member) => member.email === email)) throw new UserFacingError("Only people who have signed in can be edited here.");
    const current = db.team.find((member) => member.email === email)!;
    const role = person.role === "ADMIN" ? "ADMIN" : person.role === "WAREHOUSE" ? "WAREHOUSE" : "SALES";
    const slack = (person.slackUserId ?? "").trim();
    if (slack && !/^[UW][A-Z0-9]{6,}$/.test(slack)) {
      throw new UserFacingError(`Slack member ID for ${current.name} should look like U01ABCDEF.`);
    }
    seen.add(email);
    next.push({ email, name: current.name, role, slackUserId: slack });
  }
  for (const member of db.team) {
    if (!seen.has(member.email)) next.push(member);
  }
  const admins = next.filter((member) => member.role === "ADMIN");
  if (admins.length === 0) throw new UserFacingError("Keep at least one admin.");
  if (!next.some((member) => member.email === actorEmail && member.role === "ADMIN")) {
    throw new UserFacingError("You can't remove your own admin access from this screen.");
  }
  db.team = next;
  const at = now.toISOString();
  for (const member of next) {
    const old = previous.find((item) => item.email === member.email);
    if (!old) continue;
    if (old.role !== member.role) {
      recordAudit(db, {
        at,
        actorEmail,
        actorName: actor.name,
        action: "team.role",
        field: "role",
        oldValue: old.role,
        newValue: member.role,
        summary: `${actor.name} changed ${member.name} from ${old.role} to ${member.role}.`,
      });
    }
    if ((old.slackUserId || "") !== (member.slackUserId || "")) {
      recordAudit(db, {
        at,
        actorEmail,
        actorName: actor.name,
        action: "team.slack",
        field: "slackUserId",
        oldValue: old.slackUserId || "None",
        newValue: member.slackUserId || "None",
        summary: `${actor.name} updated the Slack ID for ${member.name}.`,
      });
    }
  }
}

export function upsertTeamMember(db: CrmDb, input: { email: string; name: string }): TeamMember {
  const email = input.email.trim().toLowerCase();
  const existing = db.team.find((member) => member.email === email);
  if (existing) {
    if (input.name.trim()) existing.name = clean(input.name, 80);
    return existing;
  }
  const member: TeamMember = {
    email,
    name: clean(input.name, 80) || email,
    role: adminEmails().includes(email) ? "ADMIN" : "SALES",
    slackUserId: "",
  };
  db.team.push(member);
  return member;
}

export type ContactWrite = {
  companyId?: string;
  name?: string;
  email?: string;
  phone?: string;
  title?: string;
  birthday?: Birthday | null;
};

export function createContact(db: CrmDb, input: ContactWrite): Contact {
  const company = db.companies.find((item) => item.id === input.companyId);
  if (!company) throw new UserFacingError("Add a company.");
  const name = clean(input.name ?? "", 120);
  if (!name) throw new UserFacingError("Add a contact name.");
  const email = (input.email ?? "").trim().toLowerCase();
  if (email && !email.includes("@")) throw new UserFacingError("The contact email looks incomplete.");
  const phone = cleanedPhone(input.phone);
  const title = clean(input.title ?? "", 80);
  const contact: Contact = { id: newId("ct"), companyId: company.id, name, email };
  if (phone) contact.phone = phone;
  if (title) contact.title = title;
  if (input.birthday) contact.birthday = copyBirthday(input.birthday);
  db.contacts.push(contact);
  return contact;
}

export function updateContact(db: CrmDb, id: string, patch: ContactWrite): Contact {
  const contact = db.contacts.find((item) => item.id === id);
  if (!contact) throw new UserFacingError("That contact was not found.", 404);
  if (has(patch, "companyId")) {
    const company = db.companies.find((item) => item.id === patch.companyId);
    if (!company) throw new UserFacingError("That company was not found.");
    contact.companyId = company.id;
  }
  if (has(patch, "name")) {
    const name = clean(patch.name ?? "", 120);
    if (!name) throw new UserFacingError("Add a contact name.");
    contact.name = name;
  }
  if (has(patch, "email")) {
    const email = (patch.email ?? "").trim().toLowerCase();
    if (email && !email.includes("@")) throw new UserFacingError("The contact email looks incomplete.");
    contact.email = email;
  }
  if (has(patch, "phone")) {
    const phone = cleanedPhone(patch.phone);
    if (phone) contact.phone = phone;
    else delete contact.phone;
  }
  if (has(patch, "title")) {
    const title = clean(patch.title ?? "", 80);
    if (title) contact.title = title;
    else delete contact.title;
  }
  if (has(patch, "birthday")) {
    if (patch.birthday) contact.birthday = copyBirthday(patch.birthday);
    else delete contact.birthday;
  }
  return contact;
}

export function contactPatchFromJson(body: Record<string, unknown>): ContactWrite {
  const patch: ContactWrite = {};
  if ("companyId" in body) patch.companyId = text(body.companyId);
  if ("name" in body) patch.name = text(body.name);
  if ("email" in body) patch.email = text(body.email);
  if ("phone" in body) patch.phone = text(body.phone);
  if ("title" in body) patch.title = text(body.title);
  const birthday = readContactBirthday(body);
  if (birthday !== undefined) patch.birthday = birthday;
  return patch;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

export function patchFromJson(body: Record<string, unknown>): DealPatch {
  const patch: DealPatch = {};
  if ("eventName" in body) patch.eventName = text(body.eventName);
  if ("companyId" in body) patch.companyId = text(body.companyId);
  if ("contactId" in body) patch.contactId = text(body.contactId);
  if ("ownerEmail" in body) patch.ownerEmail = text(body.ownerEmail);
  if ("stage" in body) patch.stage = text(body.stage) as Stage;
  if ("eventStart" in body) patch.eventStart = text(body.eventStart);
  if ("eventEnd" in body) patch.eventEnd = body.eventEnd ? text(body.eventEnd) : null;
  if ("venue" in body) patch.venue = text(body.venue);
  if ("guestCount" in body) patch.guestCount = Number(body.guestCount);
  if ("value" in body) patch.value = requireEstimatedValue(Number(body.value));
  if ("repeatClient" in body) patch.repeatClient = Boolean(body.repeatClient);
  if ("lassoUrl" in body) patch.lassoUrl = text(body.lassoUrl);
  if ("source" in body) patch.source = text(body.source) as LeadSource;
  if ("lostReason" in body) patch.lostReason = body.lostReason ? (text(body.lostReason) as LostReason) : null;
  if ("lostNote" in body) patch.lostNote = text(body.lostNote);
  if ("followUpDate" in body) patch.followUpDate = body.followUpDate ? text(body.followUpDate) : null;
  if ("followUpNote" in body) patch.followUpNote = text(body.followUpNote);
  if ("followUpAssigneeEmail" in body) {
    patch.followUpAssigneeEmail = body.followUpAssigneeEmail ? text(body.followUpAssigneeEmail) : null;
  }
  if ("rebookMonths" in body) {
    const months = Number(body.rebookMonths);
    if (months !== 9 && months !== 10) throw new UserFacingError("Rebooking is 9 or 10 months.");
    patch.rebookMonths = months;
  }
  const wonVia = readWonVia(body);
  if (wonVia !== undefined) patch.wonVia = wonVia;
  return patch;
}

export function dealFromJson(body: Record<string, unknown>): NewDealInput {
  return {
    eventName: text(body.eventName),
    companyId: text(body.companyId) || undefined,
    companyName: text(body.companyName),
    contactId: text(body.contactId) || undefined,
    contactName: text(body.contactName),
    contactEmail: text(body.contactEmail),
    contactPhone: text(body.contactPhone),
    contactTitle: text(body.contactTitle),
    contactBirthday: readContactBirthday(body),
    ownerEmail: text(body.ownerEmail) || undefined,
    stage: text(body.stage) ? (text(body.stage) as Stage) : undefined,
    eventStart: text(body.eventStart),
    eventEnd: text(body.eventEnd) || undefined,
    venue: text(body.venue),
    guestCount: body.guestCount === "" || body.guestCount == null ? 0 : Number(body.guestCount),
    value: body.value === "" || body.value == null ? 0 : requireEstimatedValue(Number(body.value)),
    repeatClient: Boolean(body.repeatClient),
    lassoUrl: text(body.lassoUrl),
    source: text(body.source) ? (text(body.source) as LeadSource) : undefined,
    followUpDate: text(body.followUpDate) || undefined,
    followUpNote: text(body.followUpNote),
    wonVia: readWonVia(body) || undefined,
  };
}

export function wonMarkFromJson(body: Record<string, unknown>): { dealId: string; wonVia?: WonVia } {
  const dealId = text(body.dealId).trim();
  if (!dealId) throw new UserFacingError("dealId is required.");
  if (!("wonVia" in body) || body.wonVia == null || body.wonVia === "") return { dealId };
  const wonVia = canonicalWonVia(body.wonVia);
  if (!wonVia) throw new UserFacingError("wonVia must be lasso or email.");
  return { dealId, wonVia };
}

/** Mark a deal Won and keep or set `wonVia`. A no-op still records the source so a direct Redis write is audited. */
export function markDealWon(db: CrmDb, id: string, wonVia: WonVia | undefined, actor: Actor, now = new Date()): Deal {
  const existing = findDeal(db, id);
  const beforeStage = existing.stage;
  const beforeVia = existing.wonVia;
  const patch: DealPatch = { stage: "Won" };
  if (wonVia) patch.wonVia = wonVia;
  const deal = applyDealPatch(db, id, patch, actor, now);
  const canonical = canonicalWonVia(deal.wonVia);
  if (canonical && deal.wonVia !== canonical) deal.wonVia = canonical;
  const stageMoved = beforeStage !== deal.stage;
  const viaChanged = (canonicalWonVia(beforeVia) ?? "") !== (canonicalWonVia(deal.wonVia) ?? "");
  if (!stageMoved && !viaChanged) {
    const suffix = wonApprovalSuffix(deal.wonVia);
    recordAudit(db, {
      at: now.toISOString(),
      actorEmail: actor.email,
      actorName: actor.name,
      action: "deal.stage",
      dealId: deal.id,
      dealName: deal.eventName,
      field: "wonVia",
      oldValue: beforeStage,
      newValue: suffix ? `Won ${suffix}` : "Won",
      summary: suffix ? `Marked ${deal.eventName} won ${suffix}.` : `Marked ${deal.eventName} won.`,
    });
    pushActivity(deal, "stage", suffix ? `Marked won ${suffix}.` : "Marked won.", actor, now);
  }
  return deal;
}
