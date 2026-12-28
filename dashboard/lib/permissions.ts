import type { Role } from "./crm/types";
import type { SessionStage } from "./types";

/**
 * Sections of the dashboard. A listed account can open only the sections named here.
 * Add another object to give the next person the same kind of limited access.
 * fetcho@firstduecom.com is never limited, even if a row is added for that address.
 */
export const SECTIONS = ["operations", "crm", "finance", "warehouse", "tasks", "admin", "security"] as const;

export type Section = (typeof SECTIONS)[number];

export type AccountGrant = {
  email: string;
  name: string;
  title: string;
  sections: readonly Section[];
};

const UNRESTRICTED = new Set(["fetcho@firstduecom.com"]);

/**
 * Same person, old fdcav.com address to the firstduecom.com address they sign in with.
 * ALLOWED_EMAILS and CRM_ADMIN_EMAILS may still name the old address. Sign-in does not.
 */
export const SIGN_IN_EMAIL_ALIASES: Readonly<Record<string, string>> = {
  "fetcho@fdcav.com": "fetcho@firstduecom.com",
  "ochoa@fdcav.com": "ochoa@firstduecom.com",
};

/** Owner emails when CRM_ADMIN_EMAILS is unset. Same person as the CRM admin default. */
export const DEFAULT_OWNER_EMAILS = ["fetcho@firstduecom.com"] as const;

/** firstduecom.com address for a known person. Other domains stay unmapped. */
export function companySignInAddress(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  const domain = at > 0 ? normalized.slice(at + 1) : "";
  if (domain === "firstduecom.com") return normalized;
  return SIGN_IN_EMAIL_ALIASES[normalized] ?? null;
}

/**
 * Named permissions. crm.pl.view is per-project profit and loss.
 * It is granted to the owner and to the Sales role, not to a list of people.
 * crm.pl.manage is Needs Routing and Project P&L close-out. Owners only.
 * Sales can view P&L and cannot review charges or mark a project Final.
 * warehouse.lasso.write is a live barcode-to-RFID write and a serialized asset add.
 * Owners, plus nix@firstduecom.com and ochoa@firstduecom.com.
 * The warehouse role does not receive it.
 */
export const CRM_PL_VIEW = "crm.pl.view" as const;
export const CRM_PL_MANAGE = "crm.pl.manage" as const;
export const WAREHOUSE_LASSO_WRITE = "warehouse.lasso.write" as const;

export type NamedPermission = typeof CRM_PL_VIEW | typeof CRM_PL_MANAGE | typeof WAREHOUSE_LASSO_WRITE;

export type PermissionGrant = {
  owners: true;
  roles: readonly Role[];
  /** Extra people for this grant only. Omit it when the grant is owners and roles. */
  emails?: readonly string[];
};

export const PERMISSION_GRANTS: Record<NamedPermission, PermissionGrant> = {
  [CRM_PL_VIEW]: { owners: true, roles: ["SALES"] },
  [CRM_PL_MANAGE]: { owners: true, roles: [] },
  [WAREHOUSE_LASSO_WRITE]: { owners: true, roles: [], emails: ["nix@firstduecom.com", "ochoa@firstduecom.com"] },
};

export type PermissionSubject = {
  email: string;
  /** CRM role, or "owner" for an operations sign-in, which is not itself a grant. */
  role: Role | "owner" | null;
};

export function ownerEmails(): string[] {
  const raw = process.env.CRM_ADMIN_EMAILS;
  const configured = !raw?.trim()
    ? []
    : raw
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);
  const source = configured.length > 0 ? configured : [...DEFAULT_OWNER_EMAILS];
  const mapped = source.map((email) => companySignInAddress(email) ?? email);
  return [...new Set(mapped)];
}

export function isOwnerEmail(email: string): boolean {
  return ownerEmails().includes(email.trim().toLowerCase());
}

/**
 * Owners receive a grant with owners set. emails are extra people for that grant only.
 * A listed account without CRM cannot receive a role grant, even if the caller passes Sales.
 */
export function hasPermission(subject: PermissionSubject | null, permission: NamedPermission): boolean {
  if (!subject) return false;
  const email = subject.email.trim().toLowerCase();
  if (!email) return false;
  const grant = PERMISSION_GRANTS[permission];
  if (grant.owners && isOwnerEmail(email)) return true;
  if (grant.emails?.some((item) => item.trim().toLowerCase() === email)) return true;
  const account = accountGrant(email);
  if (account && !account.sections.includes("crm")) return false;
  if (subject.role && subject.role !== "owner" && grant.roles.includes(subject.role)) return true;
  return false;
}

export function canViewProjectPl(subject: PermissionSubject | null): boolean {
  return hasPermission(subject, CRM_PL_VIEW);
}

/** Needs Routing and Mark Final. Owners only, including Eric. Sales cannot. */
export function canManageProjectPl(subject: PermissionSubject | null): boolean {
  return hasPermission(subject, CRM_PL_MANAGE);
}

/**
 * Website Stats is Eric only. The live sign-in address is firstduecom.com.
 * The old fdcav.com address is the same person. Other owners, CRM admins,
 * and the sample preview do not receive this page.
 */
export const WEBSITE_STATS_EMAILS = ["fetcho@firstduecom.com", "fetcho@fdcav.com"] as const;

export function canViewWebsiteStats(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if ((WEBSITE_STATS_EMAILS as readonly string[]).includes(normalized)) return true;
  return companySignInAddress(normalized) === "fetcho@firstduecom.com";
}

export function websiteStatsHttpStatus(email: string | null | undefined): 200 | 401 | 403 {
  if (!email?.trim()) return 401;
  return canViewWebsiteStats(email) ? 200 : 403;
}

/** Dedicated Website Stats page and the signed-in snapshot read. Ingest stays token-only. */
export function isWebsiteStatsSurface(pathname: string): boolean {
  if (pathname === "/api/website-traffic/snapshot") return false;
  return (
    pathname === "/websites" ||
    pathname.startsWith("/websites/") ||
    pathname === "/website-stats" ||
    pathname.startsWith("/website-stats/") ||
    pathname === "/api/website-traffic" ||
    pathname.startsWith("/api/website-traffic/")
  );
}

export function permissionHttpStatus(subject: PermissionSubject | null, permission: NamedPermission): 200 | 401 | 403 {
  if (!subject || !subject.email.trim()) return 401;
  return hasPermission(subject, permission) ? 200 : 403;
}

export function projectPlHttpStatus(subject: PermissionSubject | null): 200 | 401 | 403 {
  return permissionHttpStatus(subject, CRM_PL_VIEW);
}

export function projectPlManageHttpStatus(subject: PermissionSubject | null): 200 | 401 | 403 {
  return permissionHttpStatus(subject, CRM_PL_MANAGE);
}

export const ACCOUNT_GRANTS: readonly AccountGrant[] = [
  {
    email: "nix@firstduecom.com",
    name: "John Nix",
    title: "Senior Event Technician",
    sections: ["warehouse", "tasks"],
  },
  {
    email: "ochoa@firstduecom.com",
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

/** Cable packages sit outside /warehouse so the shop kiosk cannot open them. Warehouse staff can. */
function isCablesSurface(pathname: string): boolean {
  return pathname === "/cables" || pathname.startsWith("/cables/") || pathname === "/api/cables" || pathname.startsWith("/api/cables/");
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
  if (isCablesSurface(pathname) && grantAllows(email, "warehouse")) return { type: "next" };
  if (isTasksSurface(pathname) && grantAllows(email, "tasks")) return { type: "next" };
  if (api) return { type: "json", status: 403, error: "This account can't open that." };
  return { type: "redirect", path: home };
}
