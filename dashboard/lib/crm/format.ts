import { addDays, dateKey, diffDays, formatDayLabel, zonedDateTime } from "../time";

export function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

export function formatEventWhen(start: string, end?: string): string {
  const startLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(zonedDateTime(start, 12));
  if (!end || end === start) return startLabel;
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const endLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  }).format(zonedDateTime(end, 12));
  return `${startLabel.replace(`, ${start.slice(0, 4)}`, "")}–${endLabel}`;
}

export function followUpLabel(followUpDate: string | undefined, today: string): string {
  if (!followUpDate) return "No follow-up set";
  return formatDayLabel(followUpDate, today);
}

export function daysSince(iso: string, today: string): number {
  const key = dateKey(new Date(iso));
  return diffDays(today, key);
}

export function phoneHref(phone: string | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `tel:+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `tel:+${digits}`;
  if (digits.length > 7) return `tel:+${digits}`;
  return null;
}

export function phoneLabel(phone: string | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (local.length !== 10) return phone;
  return `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`;
}

export { addDays, formatDayLabel };
