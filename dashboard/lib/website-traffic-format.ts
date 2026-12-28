import { TIME_ZONE } from "./time";
import type { WebsiteTrafficGa4 } from "./website-traffic";

export function formatWebsiteTrafficCount(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function formatWebsiteTrafficUpdated(iso: string, now = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const deltaMs = now.getTime() - then.getTime();
  const minutes = Math.round(deltaMs / 60_000);
  if (minutes >= 0 && minutes < 1) return "Updated just now";
  if (minutes >= 1 && minutes < 60) return `Updated ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours >= 1 && hours < 24) return `Updated ${hours} hr ago`;
  return `Updated ${new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(then)}`;
}

export function formatLeadBreakdown(leads: WebsiteTrafficGa4["realLeads"]): string {
  const forms = `${leads.formSubmits} form${leads.formSubmits === 1 ? "" : "s"}`;
  const calls = `${leads.clickToCalls} call${leads.clickToCalls === 1 ? "" : "s"}`;
  return `${forms} · ${calls}`;
}

export function formatSearchCtr(ctr: number): string {
  const percent = ctr <= 1 ? ctr * 100 : ctr;
  return `${percent.toFixed(1)}%`;
}
