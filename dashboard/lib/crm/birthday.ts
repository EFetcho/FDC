import { addDays, dateKey, zonedDateTime } from "../time";
import type { Birthday } from "./types";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export const BIRTHDAY_WINDOW_DAYS = 7;

const BIRTHDAY_KEYS = new Set(["month", "day", "year"]);

export type UpcomingBirthday = {
  contactId: string;
  name: string;
  companyId: string;
  companyName: string;
  birthday: Birthday;
  date: string;
  daysAway: number;
};

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(month: number, year?: number): number {
  if (month === 2) return year == null || isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

function currentBirthYear(now = new Date()): number {
  return Number(dateKey(now).slice(0, 4));
}

function blank(value: unknown): boolean {
  return value == null || String(value).trim() === "";
}

/** Missing birthdays are valid. A present birthday must be month, day, and an optional year. */
export function storedBirthdayAllowed(value: unknown): boolean {
  return value == null || birthdayIssue(value) == null;
}

export function isBirthday(value: unknown): value is Birthday {
  return value != null && birthdayIssue(value) == null;
}

export function birthdayIssue(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "A birthday needs a month and a day. The year is optional.";
  }
  const row = value as Record<string, unknown>;
  for (const key of Object.keys(row)) {
    if (!BIRTHDAY_KEYS.has(key)) return "A birthday can only include a month, a day, and an optional year.";
  }
  const month = row.month;
  if (!Number.isInteger(month) || (month as number) < 1 || (month as number) > 12) {
    return "Birthday month needs to be from January to December.";
  }
  const monthNum = month as number;
  let yearNum: number | undefined;
  if ("year" in row) {
    if (!Number.isInteger(row.year)) return "Birthday year needs four digits, or leave it blank.";
    yearNum = row.year as number;
    const max = currentBirthYear();
    if (yearNum < 1900) return "Birthday year needs to be 1900 or later.";
    if (yearNum > max) return "Birthday year cannot be in the future.";
  }
  const day = row.day;
  const maxDay = daysInMonth(monthNum, yearNum);
  if (!Number.isInteger(day) || (day as number) < 1 || (day as number) > maxDay) {
    if (monthNum === 2 && day === 29 && yearNum != null) {
      return `${yearNum} was not a leap year, so February 29 is not a real date. Leave the year blank if you are not sure.`;
    }
    return `${MONTHS[monthNum - 1]} does not have that day.`;
  }
  return null;
}

/** Blank month, day, and year means no birthday. A partial birthday is an error. */
export function parseBirthdayParts(
  month: unknown,
  day: unknown,
  year: unknown,
): { birthday: Birthday | null; issue: string | null } {
  const yearText = year == null ? "" : String(year).trim();
  if (blank(month) && blank(day) && yearText === "") return { birthday: null, issue: null };
  if (blank(month) || blank(day)) {
    return { birthday: null, issue: "A birthday needs a month and a day. The year is optional." };
  }
  let yearNum: number | undefined;
  if (yearText !== "") {
    if (!/^\d{4}$/.test(yearText)) {
      return { birthday: null, issue: "Birthday year needs four digits, or leave it blank." };
    }
    yearNum = Number(yearText);
  }
  const birthday: Birthday = { month: Number(month), day: Number(day) };
  if (yearNum != null) birthday.year = yearNum;
  const issue = birthdayIssue(birthday);
  if (issue) return { birthday: null, issue };
  return { birthday, issue: null };
}

export function formatBirthday(birthday: Birthday, style: "short" | "long" = "short"): string {
  const names = style === "long" ? MONTHS : SHORT_MONTHS;
  const label = `${names[birthday.month - 1]} ${birthday.day}`;
  return birthday.year ? `${label}, ${birthday.year}` : label;
}

/** Month and day only, so a known year does not change the sort. Blank when missing. */
export function birthdaySortKey(birthday: Birthday | null | undefined): string {
  if (!isBirthday(birthday)) return "";
  return `${String(birthday.month).padStart(2, "0")}-${String(birthday.day).padStart(2, "0")}`;
}

export function formatBirthdayDate(key: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(zonedDateTime(key, 12));
}

export function formatMonthDay(key: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(zonedDateTime(key, 12));
}

/** Builds a birthday from a real calendar date. Drops a year that would make that date invalid. */
export function birthdayFromDate(key: string, year?: number): Birthday {
  const [, month, day] = key.split("-").map(Number);
  const birthday: Birthday = { month, day };
  if (year != null && birthdayIssue({ month, day, year }) == null) birthday.year = year;
  return birthday;
}

export function upcomingBirthdays(
  contacts: readonly { id: string; name: string; companyId: string; birthday?: Birthday | null }[],
  companies: readonly { id: string; name: string }[],
  today: string,
  withinDays = BIRTHDAY_WINDOW_DAYS,
): UpcomingBirthday[] {
  const companyName = new Map(companies.map((company) => [company.id, company.name]));
  const rows: UpcomingBirthday[] = [];
  for (const contact of contacts) {
    if (!isBirthday(contact.birthday)) continue;
    const birthday = contact.birthday;
    for (let offset = 0; offset < withinDays; offset += 1) {
      const date = addDays(today, offset);
      const [, month, day] = date.split("-").map(Number);
      if (birthday.month !== month || birthday.day !== day) continue;
      rows.push({
        contactId: contact.id,
        name: contact.name,
        companyId: contact.companyId,
        companyName: companyName.get(contact.companyId) || "Unknown company",
        birthday,
        date,
        daysAway: offset,
      });
      break;
    }
  }
  rows.sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return rows;
}
