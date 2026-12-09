import { accountGrant } from "../permissions";
import type { Role, TeamMember } from "./types";

export const DEFAULT_ALLOWED_DOMAINS = ["fdcav.com", "firstduecom.com"];
export const DEFAULT_ADMIN_EMAILS = ["fetcho@fdcav.com", "fetcho@firstduecom.com"];

function splitList(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function allowedDomains(): string[] {
  const configured = splitList(process.env.ALLOWED_DOMAINS).map((domain) => domain.replace(/^@/, ""));
  return configured.length > 0 ? configured : [...DEFAULT_ALLOWED_DOMAINS];
}

/** Extra addresses allowed in addition to ALLOWED_DOMAINS. Unset means none. */
export function extraAllowedEmails(): string[] {
  return splitList(process.env.ALLOWED_EMAILS);
}

export function adminEmails(): string[] {
  const configured = splitList(process.env.CRM_ADMIN_EMAILS);
  return configured.length > 0 ? configured : [...DEFAULT_ADMIN_EMAILS];
}

export function crmEmailAllowed(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const domain = normalized.split("@")[1] ?? "";
  if (!domain || !normalized.includes("@")) return false;
  if (allowedDomains().includes(domain)) return true;
  return extraAllowedEmails().includes(normalized);
}

export function roleLabel(role: Role): string {
  if (role === "ADMIN") return "Admin";
  if (role === "WAREHOUSE") return "Warehouse";
  return "Sales";
}

export function resolveRole(email: string, team: TeamMember[]): Role {
  const normalized = email.trim().toLowerCase();
  const grant = accountGrant(normalized);
  // A listed account keeps the warehouse role even if CRM settings say Sales or Admin.
  if (grant && !grant.sections.includes("crm") && !grant.sections.includes("admin")) return "WAREHOUSE";
  const member = team.find((person) => person.email === normalized);
  if (member) return member.role;
  if (adminEmails().includes(normalized)) return "ADMIN";
  return "SALES";
}
