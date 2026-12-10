import type { Role } from "./crm/types";
import type { SessionStage } from "./types";

/**
 * Sections of the dashboard. A listed account can open only the sections named here.
 * Add another object to give the next person the same kind of limited access.
 * fetcho@fdcav.com and fetcho@firstduecom.com are never limited, even if a row is added for them.
 */
export const SECTIONS = ["operations", "crm", "finance", "warehouse", "tasks", "admin", "security"] as const;

export type Section = (typeof SECTIONS)[number];

export type AccountGrant = {
  email: string;
  name: string;
  title: string;
  sections: readonly Section[];
};

const UNRESTRICTED = new Set(["fetcho@fdcav.com", "fetcho@firstduecom.com"]);

/** Owner emails when CRM_ADMIN_EMAILS is unset. Same people as the CRM admin default. */
export const DEFAULT_OWNER_EMAILS = ["fetcho@fdcav.com", "fetcho@firstduecom.com"] as const;

/**
 * Named permissions.
 * crm.pl.view is per-project profit and loss, granted to the owner and the Sales role.
 * tasks.native is the dashboard-owned task list. It starts with the owner only.
 * To turn it on for one person, add their email to emails.
 * To turn it on for a role, add that role to roles (ADMIN, SALES, or WAREHOUSE).
 */
export const CRM_PL_VIEW = "crm.pl.view" as const;
export const TASKS_NATIVE = "tasks.native" as const;

export type NamedPermission = typeof CRM_PL_VIEW | typeof TASKS_NATIVE;

export type PermissionGrant = {
  owners: boolean;
  roles: readonly Role[];
  /** Dashboard emails, lowercase. Leave empty until a person should have this. */
  emails?: readonly string[];
};

export const PERMISSION_GRANTS: Record<NamedPermission, PermissionGrant> = {
  [CRM_PL_VIEW]: { owners: true, roles: ["SALES"] },
  [TASKS_NATIVE]: { owners: true, roles: [], emails: [] },
};

export type PermissionSubject = {
  email: string;
  /** CRM role, or "owner" for an operations sign-in, which is not itself a grant. */
  role: Role | "owner" | null;
};

export function ownerEmails(): string[] {
  const raw = process.env.CRM_ADMIN_EMAILS;
  if (!raw?.trim()) return [...DEFAULT_OWNER_EMAILS];
  const configured = raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return configured.length > 0 ? configured : [...DEFAULT_OWNER_EMAILS];
}

export function isOwnerEmail(email: string): boolean {
  return ownerEmails().includes(email.trim().toLowerCase());
}

/**
 * True when this grant covers the person.
 * blockCrewWithoutCrm keeps project P&L off warehouse accounts even if a caller passes Sales.
 * tasks.native does not use that block, so a later email or role grant can include the crew.
 */
export function matchesPermissionGrant(
  grant: PermissionGrant,
  subject: PermissionSubject | null,
  options?: { blockCrewWithoutCrm?: boolean },
): boolean {
  if (!subject) return false;
  const email = subject.email.trim().toLowerCase();
  if (!email) return false;
  if (grant.owners && isOwnerEmail(email)) return true;
  if (grant.emails?.some((item) => item.trim().toLowerCase() === email)) return true;
  if (options?.blockCrewWithoutCrm) {
    const account = accountGrant(email);
    if (account && !account.sections.includes("crm")) return false;
  }
  if (subject.role && subject.role !== "owner" && grant.roles.includes(subject.role)) return true;
  return false;
}

/**
 * crm.pl.view: owner emails, and every Sales role.
 * A listed Warehouse and Tasks account cannot receive it, even if a caller passes Sales.
 * tasks.native: owner emails until an email or role is added on that grant.
 */
export function hasPermission(subject: PermissionSubject | null, permission: NamedPermission): boolean {
  return matchesPermissionGrant(PERMISSION_GRANTS[permission], subject, {
    blockCrewWithoutCrm: permission === CRM_PL_VIEW,
  });
}

export function canViewProjectPl(subject: PermissionSubject | null): boolean {
  return hasPermission(subject, CRM_PL_VIEW);
}

export function permissionHttpStatus(subject: PermissionSubject | null, permission: NamedPermission): 200 | 401 | 403 {
  if (!subject || !subject.email.trim()) return 401;
  return hasPermission(subject, permission) ? 200 : 403;
}

export function projectPlHttpStatus(subject: PermissionSubject | null): 200 | 401 | 403 {
  return permissionHttpStatus(subject, CRM_PL_VIEW);
}

export const ACCOUNT_GRANTS: readonly AccountGrant[] = [
  {
    email: "nix@firstduecom.com",
    name: "John Nix",
    title: "Senior Event Technician",
    sections: ["warehouse", "tasks"],
  },
  {
    email: "ochoa@fdcav.com",
    name: "Nate Ochoa",
    title: "Lead Audio Tech",
    sections: ["warehouse", "tasks"],
  },
  {
    email: "dajnowski@firstduecom.com",
    name: "John Dajnowski",
    title: "VP of Strategic Accounts",
    sections: ["crm", "tasks"],
  },
];

export function accountGrant(email: string): AccountGrant | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized || UNRESTRICTED.has(normalized)) return null;
  return ACCOUNT_GRANTS.find((account) => account.email === normalized) ?? null;
}

export function grantAllows(email: string, section: Section): boolean {
  const grant = accountGrant(email);
  return Boolean(grant?.sections.includes(section));
}

/**
 * CRM accounts keep the sales Google sign-in.
 * Warehouse accounts use the operations Google sign-in and cannot open the CRM with that cookie.
 */
export function keepsCrmSignIn(email: string): boolean {
  return Boolean(accountGrant(email)?.sections.includes("crm"));
}

/** Where a finished sign-in should land. Unlisted accounts stay on the operations home page. */
export function homePath(email: string): "/warehouse" | "/tasks" | "/crm" | "/" {
  const grant = accountGrant(email);
  if (!grant) return "/";
  if (grant.sections.includes("crm")) return "/crm";
  if (grant.sections.includes("warehouse")) return "/warehouse";
  if (grant.sections.includes("tasks")) return "/tasks";
  return "/";
}

function isApi(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function isWarehouseSurface(pathname: string): boolean {
  return pathname === "/warehouse" || pathname.startsWith("/warehouse/") || pathname === "/api/warehouse" || pathname.startsWith("/api/warehouse/");
}

function isTasksSurface(pathname: string): boolean {
  return pathname === "/tasks" || pathname.startsWith("/tasks/") || pathname === "/api/tasks" || pathname.startsWith("/api/tasks/");
}

function isCrmSurface(pathname: string): boolean {
  return pathname === "/crm" || pathname.startsWith("/crm/") || pathname === "/api/crm" || pathname.startsWith("/api/crm/");
}

/**
 * Company books. Project P&L is not included: Sales opens /crm/pl, and that
 * page and its API check crm.pl.view. Warehouse still cannot open /crm.
 */
function isFinancePath(pathname: string): boolean {
  return (
    pathname === "/financials" ||
    pathname.startsWith("/financials/") ||
    pathname === "/api/finance" ||
    pathname.startsWith("/api/finance/") ||
    pathname === "/api/crm/finance" ||
    pathname.startsWith("/api/crm/finance/")
  );
}

/** Google sign-in and sign-out. Old authenticator routes are not included. */
function isSignInPath(pathname: string): boolean {
  if (pathname === "/api/auth/demo" || pathname.startsWith("/api/crm/auth/demo")) return false;
  if (pathname === "/login") return true;
  if (pathname === "/api/auth/google" || pathname === "/api/auth/callback" || pathname === "/api/auth/logout") return true;
  if (pathname === "/api/crm/auth" || pathname.startsWith("/api/crm/auth/")) return true;
  return false;
}

export type LimitedDecision =
  | { type: "next" }
  | { type: "redirect"; path: string }
  | { type: "json"; status: 403; error: string };

/**
 * Server gate for a limited account. Pages redirect. APIs return 403.
 * Warehouse and Tasks are allowed only after Google sign-in has finished.
 */
export function limitedMiddlewareDecision(pathname: string, stage: SessionStage, email: string): LimitedDecision {
  const home = homePath(email);
  const api = isApi(pathname);

  if (stage !== "full") {
    if (isSignInPath(pathname)) return { type: "next" };
    if (api) return { type: "json", status: 403, error: "Sign in with Google first." };
    return { type: "redirect", path: "/login" };
  }

  if (pathname === "/login" || pathname === "/enroll" || pathname === "/verify" || pathname === "/security" || pathname === "/crm/login") {
    return { type: "redirect", path: home };
  }
  if (pathname === "/warehouse/login") return { type: "redirect", path: grantAllows(email, "warehouse") ? "/warehouse" : home };
  if (pathname === "/tasks/login") return { type: "redirect", path: grantAllows(email, "tasks") ? "/tasks" : home };
  if (isSignInPath(pathname)) return { type: "next" };

  if (isFinancePath(pathname) && !grantAllows(email, "finance")) {
    return api ? { type: "json", status: 403, error: "This account can't open financials." } : { type: "redirect", path: home };
  }
  if (isCrmSurface(pathname) && grantAllows(email, "crm")) return { type: "next" };
  if (isWarehouseSurface(pathname) && grantAllows(email, "warehouse")) return { type: "next" };
  if (isTasksSurface(pathname) && grantAllows(email, "tasks")) return { type: "next" };
  if (api) return { type: "json", status: 403, error: "This account can't open that." };
  return { type: "redirect", path: home };
}
