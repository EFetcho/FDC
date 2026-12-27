import { NextResponse } from "next/server";
import {
  KIOSK_COOKIE,
  clientIp,
  createKioskCookie,
  kioskActivationAllowed,
  kioskCookieOptions,
} from "../../../../lib/warehouse/kiosk";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "no-store" };

function deny(): NextResponse {
  return NextResponse.json({ error: "Warehouse kiosk login is not available." }, { status: 403, headers: PRIVATE });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const ip = clientIp({ headers: request.headers });
  if (!(await kioskActivationAllowed(token, ip))) return deny();

  const now = Date.now();
  const cookie = await createKioskCookie(now);
  const response = NextResponse.redirect(new URL("/warehouse", request.url), 302);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(KIOSK_COOKIE, cookie.value, kioskCookieOptions(cookie.exp, now));
  return response;
}
