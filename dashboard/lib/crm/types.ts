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

export const FOLLOW_UP_STATUSES = [
  "Overdue",
  "Due Today",
  "On Track",
  "Snoozed / Future",
  "Inactive",
] as const;

export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export type Role = "ADMIN" | "SALES";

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

export type Contact = {
  id: string;
  companyId: string;
  name: string;
  email: string;
  phone?: string;
  title?: string;
};

export type TeamMember = {
  email: string;
  name: string;
  role: Role;
  slackUserId: string;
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
  activities: Activity[];
};

export type CrmDb = {
  version: 1;
  companies: Company[];
  contacts: Contact[];
  deals: Deal[];
  team: TeamMember[];
};

export type Actor = {
  email: string;
  name: string;
};
