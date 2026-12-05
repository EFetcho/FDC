import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "./lib/session";

function isCrmPath(pathname: string): boolean {
  return pathname === "/crm" || pathname.startsWith("/crm/") || pathname === "/api/crm" || pathname.startsWith("/api/crm/");
}

function isTasksPath(pathname: string): boolean {
  return pathname === "/tasks" || pathname.startsWith("/tasks/") || pathname === "/api/tasks" || pathname.startsWith("/api/tasks/");
}

function skipsOperationsSession(pathname: string): boolean {
  return (
    isCrmPath(pathname) ||
    isTasksPath(pathname) ||
    pathname === "/api/cron/slack-reminders" ||
    // The outside job posts with FINANCE_INGEST_TOKEN. It has no browser session.
    pathname === "/api/finance/ingest"
  );
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/brand")) return NextResponse.next();
  // Owner check happens on the page. Send strangers to sign-in before any HTML.
  if (pathname === "/financials") {
    const ops = await readSession(request.cookies.get("fdc_session")?.value);
    const hasCrm = Boolean(request.cookies.get("fdc_crm_session")?.value);
    if ((!ops || ops.stage !== "full") && !hasCrm) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return NextResponse.next();
  }
  // The sales CRM signs in on its own. The Slack cron checks CRON_SECRET in the route.
  if (skipsOperationsSession(pathname)) return NextResponse.next();

  const session = await readSession(request.cookies.get("fdc_session")?.value);

  if (pathname.startsWith("/api/auth")) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    if (!session || session.stage !== "full") {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    return NextResponse.next();
  }

  if (!session) {
    if (pathname === "/login") return NextResponse.next();
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (session.stage === "full") {
    if (pathname === "/login" || pathname === "/enroll" || pathname === "/verify") {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  if (session.stage === "pending" || session.stage === "codes") {
    if (pathname === "/enroll") return NextResponse.next();
    return NextResponse.redirect(new URL("/enroll", request.url));
  }

  if (session.stage === "verify") {
    if (pathname === "/verify") return NextResponse.next();
    return NextResponse.redirect(new URL("/verify", request.url));
  }

  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|fdc-logo.png).*)"],
};
