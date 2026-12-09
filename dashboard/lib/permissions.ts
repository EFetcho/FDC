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
