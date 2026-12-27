import { NextResponse } from "next/server";
import { KIOSK_COOKIE, clearKioskCookieOptions } from "../../../../../lib/warehouse/kiosk";

export const dynamic = "force-dynamic";

function logout(request: Request) {
  const response = NextResponse.redirect(new URL("/warehouse/login", request.url), 302);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(KIOSK_COOKIE, "", clearKioskCookieOptions());
  return response;
}

export async function GET(request: Request) {
  return logout(request);
}

export async function POST(request: Request) {
  return logout(request);
}
