import { cookies, headers } from "next/headers";
import {
  KIOSK_COOKIE,
  clientIpFromHeaders,
  ipAllowed,
  kioskEnabled,
  kioskViewer,
  readKioskCookie,
} from "./kiosk";

type KioskViewer = ReturnType<typeof kioskViewer>;

export type KioskAccess = "none" | "ok" | "ip-denied";

export async function inspectKioskAccess(): Promise<KioskAccess> {
  if (!kioskEnabled()) return "none";
  const jar = await cookies();
  const session = await readKioskCookie(jar.get(KIOSK_COOKIE)?.value);
  if (!session) return "none";
  const ip = clientIpFromHeaders(await headers());
  return ipAllowed(ip) ? "ok" : "ip-denied";
}

export async function currentKioskViewer(): Promise<KioskViewer | null> {
  return (await inspectKioskAccess()) === "ok" ? kioskViewer() : null;
}
