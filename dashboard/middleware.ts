import { NextResponse, type NextRequest } from "next/server";
import { accountGrant, canViewWebsiteStats, isWebsiteStatsSurface, limitedMiddlewareDecision } from "./lib/permissions";
import { LOGIN_HINT_COOKIE, LOGIN_HINT_MAX_AGE, createSession, extendedFullExpiry, readSession, sessionCookieOptions } from "./lib/session";
import type { Session } from "./lib/types";
import {
  KIOSK_COOKIE,
  clientIp,
  ipAllowed,
  kioskEnabled,
  kioskMiddlewareDecision,
  readKioskCookie,
} from "./lib/warehouse/kiosk";

async function finish(response: NextResponse, request: NextRequest, session: Session | null): Promise<NextResponse> {
  if (!session || session.stage !== "full") return response;
  const exp = extendedFullExpiry(session);
  if (exp !== null) {
    response.cookies.set("fdc_session", await createSession({ ...session, exp }), sessionCookieOptions(exp));
  }
  if (!session.demo && (exp !== null || !request.cookies.get(LOGIN_HINT_COOKIE)?.value)) {
    response.cookies.set(LOGIN_HINT_COOKIE, session.email, sessionCookieOptions(Date.now() + LOGIN_HINT_MAX_AGE * 1000));
  }
  return response;
}

function isCrmPath(pathname: string): boolean {
  return pathname === "/crm" || pathname.startsWith("/crm/") || pathname === "/api/crm" || pathname.startsWith("/api/crm/");
}

function isTasksPath(pathname: string): boolean {
  return pathname === "/tasks" || pathname.startsWith("/tasks/") || pathname === "/api/tasks" || pathname.startsWith("/api/tasks/");
}

function isWarehousePath(pathname: string): boolean {
  return pathname === "/warehouse" || pathname.startsWith("/warehouse/") || pathname === "/api/warehouse" || pathname.startsWith("/api/warehouse/");
}

function skipsOperationsSession(pathname: string): boolean {
  return (
    isCrmPath(pathname) ||
    isTasksPath(pathname) ||
    isWarehousePath(pathname) ||
    pathname === "/cables" ||
    pathname.startsWith("/cables/") ||
    pathname === "/api/cables" ||
    pathname.startsWith("/api/cables/") ||
    pathname === "/api/cron/slack-reminders" ||
    pathname === "/api/cron/mark-won" ||
    // The outside job posts with FINANCE_INGEST_TOKEN. It has no browser session.
    pathname === "/api/finance/ingest" ||
    pathname === "/api/widget/today" ||
    pathname === "/api/website-traffic/snapshot"
  );
}

async function kioskResponse(request: NextRequest): Promise<NextResponse | null> {
  if (!kioskEnabled()) return null;
  const session = await readKioskCookie(request.cookies.get(KIOSK_COOKIE)?.value);
  if (!session) return null;
  const decision = kioskMiddlewareDecision(request.nextUrl.pathname, ipAllowed(clientIp(request)));
  if (decision.type === "json") return NextResponse.json({ error: decision.error }, { status: decision.status });
  if (decision.type === "redirect") return NextResponse.redirect(new URL(decision.path, request.url), 302);
  return NextResponse.next();
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/brand")) return NextResponse.next();

  const kiosk = await kioskResponse(request);
  if (kiosk) return kiosk;

  // Scriptable and the website snapshot job call these with a Bearer token and no browser session.
  if (pathname === "/api/widget/today" || pathname === "/api/website-traffic/snapshot") return NextResponse.next();

  const early = await readSession(request.cookies.get("fdc_session")?.value);
  if (early && accountGrant(early.email)) {
    const decision = limitedMiddlewareDecision(pathname, early.stage, early.email);
    if (decision.type === "json") return NextResponse.json({ error: decision.error }, { status: decision.status });
    if (decision.type === "redirect") {
      return finish(NextResponse.redirect(new URL(decision.path, request.url)), request, early.stage === "full" ? early : null);
    }
    return finish(NextResponse.next(), request, early.stage === "full" ? early : null);
  }
  // Owner check happens on the page. Send strangers to sign-in before any HTML.
  if (pathname === "/financials") {
    const ops = await readSession(request.cookies.get("fdc_session")?.value);
    const hasCrm = Boolean(request.cookies.get("fdc_crm_session")?.value);
    if ((!ops || ops.stage !== "full") && !hasCrm) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return finish(NextResponse.next(), request, ops && ops.stage === "full" ? ops : null);
  }
  // The sales CRM, Tasks, and Warehouse sign in on their own. Cron routes check CRON_SECRET themselves.
  if (skipsOperationsSession(pathname)) return NextResponse.next();

  const session = await readSession(request.cookies.get("fdc_session")?.value);

  if (pathname.startsWith("/api/auth")) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    if (!session || session.stage !== "full") {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    if (isWebsiteStatsSurface(pathname) && !canViewWebsiteStats(session.email)) {
      return NextResponse.json({ error: "This account can't open website stats." }, { status: 403 });
    }
    return finish(NextResponse.next(), request, session);
  }

  if (!session) {
    if (pathname === "/login") return NextResponse.next();
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (session.stage === "full") {
    if (pathname === "/login" || pathname === "/enroll" || pathname === "/verify" || pathname === "/security") {
      return finish(NextResponse.redirect(new URL("/", request.url)), request, session);
    }
    if (isWebsiteStatsSurface(pathname) && !canViewWebsiteStats(session.email)) {
      return finish(NextResponse.redirect(new URL("/", request.url)), request, session);
    }
    return finish(NextResponse.next(), request, session);
  }

  if (pathname === "/login" || pathname.startsWith("/api/auth")) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|fdc-logo.png).*)"],
};
