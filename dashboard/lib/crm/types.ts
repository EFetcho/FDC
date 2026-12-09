export const STAGES = [
  "New Lead",
  "Contacted",
  "Discovery / Site Visit",
  "Quote Sent",
  "Negotiating",
  "Won",
  "Lost",
  "Nurture",
] as const;

export type Stage = (typeof STAGES)[number];

export const LEAD_SOURCES = [
  "Referral",
  "Website",
  "Repeat Client",
  "Venue Partner",
  "Cold Outreach",
  "Other",
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LOST_REASONS = [
  "Price",
  "Venue In-House AV",
  "Event Canceled",
  "Ghosted",
  "Date Conflict",
  "Other",
] as const;

export type LostReason = (typeof LOST_REASONS)[number];

/** How a Won deal was approved. Only these two values tag the #av-sales Won post. */
export const WON_VIA = ["lasso", "email"] as const;

export type WonVia = (typeof WON_VIA)[number];

export const FOLLOW_UP_STATUSES = [
  "Overdue",
  "Due Today",
  "On Track",
  "Snoozed / Future",
  "Inactive",
] as const;

export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export type Role = "ADMIN" | "SALES" | "WAREHOUSE";

export type ActivityKind = "note" | "email" | "call" | "stage" | "followup" | "system";

export type Activity = {
  id: string;
  at: string;
  kind: ActivityKind;
  text: string;
  by: string;
};

export type Company = {
  id: string;
  name: string;
  city: string;
  website?: string;
  notes?: string;
};

/** Month and day are required together. Year is omitted when it is unknown. */
export type Birthday = {
  month: number;
  day: number;
  year?: number;
};

export type Contact = {
  id: string;
  companyId: string;
  name: string;
  email: string;
  phone?: string;
  title?: string;
  birthday?: Birthday;
};

export type TeamMember = {
  email: string;
  name: string;
  role: Role;
  slackUserId: string;
};

export const AUDIT_ACTIONS = [
  "deal.created",
  "deal.stage",
  "deal.followup",
  "deal.value",
  "deal.updated",
  "deal.note",
  "deal.email",
  "deal.call",
  "team.role",
  "team.slack",
  "session.signin",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntry = {
  id: string;
  at: string;
  actorEmail: string;
  actorName: string;
  action: AuditAction;
  summary: string;
  dealId?: string;
  dealName?: string;
  field?: string;
  oldValue?: string;
  newValue?: string;
};

export type Presence = {
  email: string;
  name: string;
  lastSignInAt?: string;
  lastActiveAt?: string;
};

export type Deal = {
  id: string;
  eventName: string;
  companyId: string;
  contactId: string;
  ownerEmail: string;
  stage: Stage;
  eventStart: string;
  eventEnd?: string;
  venue: string;
  guestCount: number;
  value: number;
  repeatClient: boolean;
  lassoUrl: string;
  source: LeadSource;
  lostReason?: LostReason;
  lostNote?: string;
  followUpDate?: string;
  followUpNote?: string;
  followUpAssigneeEmail?: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  wonAt?: string;
  /**
   * Approval that tagged the Won Slack post. The post reads this field only.
   * `lasso` and `email` (trim + lowercase) add the tag. Missing or anything else leaves the post untagged.
   */
  wonVia?: WonVia;
  activities: Activity[];
};

export type CrmDb = {
  version: 1;
  companies: Company[];
  contacts: Contact[];
  deals: Deal[];
  team: TeamMember[];
  audit: AuditEntry[];
  presence: Presence[];
};

export type Actor = {
  email: string;
  name: string;
};
