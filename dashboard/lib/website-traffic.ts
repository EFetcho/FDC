import { createHash, timingSafeEqual } from "crypto";
import { UserFacingError } from "./errors";
import { store } from "./store";

export const WEBSITE_TRAFFIC_SNAPSHOT_KEY = "fdc:website-traffic:snapshot";
export const WEBSITE_TRAFFIC_CACHE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const COUNT_LIMIT = 1_000_000_000;
const LABEL_LIMIT = 80;
const PATH_LIMIT = 240;
const QUERY_LIMIT = 200;
const CHANNEL_LIMIT = 20;
const PAGE_LIMIT = 20;
const QUERY_ROW_LIMIT = 20;

export type WebsiteTrafficChannel = {
  channel: string;
  sessions: number;
  users: number;
};

export type WebsiteTrafficPage = {
  path: string;
  views: number;
  users: number;
};

export type WebsiteTrafficQuery = {
  query: string;
  clicks: number;
  impressions: number;
};

export type WebsiteTrafficGa4 = {
  activeUsers: number;
  newUsers: number;
  sessions: number;
  pageviews: number;
  realLeads: { total: number; formSubmits: number; clickToCalls: number };
  contactPageViews?: number;
  channels: WebsiteTrafficChannel[];
  topPages: WebsiteTrafficPage[];
};

export type WebsiteTrafficSearchConsole = {
  periodLabel: string;
  clicks: number;
  impressions: number;
  ctr: number;
  avgPosition: number;
  topQueries: WebsiteTrafficQuery[];
};

export type WebsiteTrafficSnapshot = {
  updatedAt: string;
  periodLabel: string;
  ga4: WebsiteTrafficGa4;
  searchConsole?: WebsiteTrafficSearchConsole;
  /** Optional FDC Emergency Vinyl Co (fdcemergency.com) snapshot. Older payloads omit it. */
  fdcemergency?: EmergencyVinylSnapshot;
};

export type EmergencyVinylChannel = {
  channel: string;
  sessions: number;
  users?: number;
};

export type EmergencyVinylGa4 = {
  activeUsers: number;
  sessions: number;
  clicks: number;
  addToCarts: number;
  purchases: number;
  channels: EmergencyVinylChannel[];
};

export type EmergencyVinylSnapshot = {
  updatedAt: string;
  periodLabel: string;
  propertyId?: string;
  measurementId?: string;
  ga4: EmergencyVinylGa4;
};

export type WebsiteTrafficBundle = {
  snapshot: WebsiteTrafficSnapshot | null;
  fdcemergency: EmergencyVinylSnapshot;
};

/** Verified 28-day GA4 snapshot for fdcemergency.com as of Dec 28, 2026. Property 286307641 / G-JF53J4ZKDZ. */
export const EMERGENCY_VINYL_SEED: EmergencyVinylSnapshot = {
  updatedAt: "2026-12-28T20:00:00.000Z",
  periodLabel: "Last 28 days",
  propertyId: "286307641",
  measurementId: "G-JF53J4ZKDZ",
  ga4: {
    activeUsers: 955,
    sessions: 1142,
    clicks: 185,
    addToCarts: 19,
    purchases: 9,
    channels: [
      { channel: "Referral", sessions: 431 },
      { channel: "Direct", sessions: 425 },
      { channel: "Organic Social", sessions: 181 },
      { channel: "Organic Search", sessions: 104 },
      { channel: "AI Assistant", sessions: 1 },
    ],
  },
};

export type WebsiteTrafficAuthStatus = "ok" | "unauthorized";

export type WebsiteTrafficStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
};

const TOP_FIELDS = ["updatedAt", "periodLabel", "ga4", "searchConsole", "fdcemergency"];
const EMERGENCY_FIELDS = ["updatedAt", "periodLabel", "propertyId", "measurementId", "ga4"];
const EMERGENCY_GA4_FIELDS = ["activeUsers", "sessions", "clicks", "addToCarts", "purchases", "channels"];
const EMERGENCY_CHANNEL_FIELDS = ["channel", "sessions", "users"];
const GA4_FIELDS = [
  "activeUsers",
  "newUsers",
  "sessions",
  "pageviews",
  "realLeads",
  "contactPageViews",
  "channels",
  "topPages",
];
const LEAD_FIELDS = ["total", "formSubmits", "clickToCalls"];
const CHANNEL_FIELDS = ["channel", "sessions", "users"];
const PAGE_FIELDS = ["path", "views", "users"];
const SEARCH_FIELDS = ["periodLabel", "clicks", "impressions", "ctr", "avgPosition", "topQueries"];
const QUERY_FIELDS = ["query", "clicks", "impressions"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function assertOnly(record: Record<string, unknown>, allowed: string[], label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw new UserFacingError(`${label} has an unknown field (${key}).`);
  }
}

function readLabel(value: unknown, label: string, max = LABEL_LIMIT): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    throw new UserFacingError(`${label} must be a short label.`);
  }
  return value.trim();
}

function readCount(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < 0 || value > COUNT_LIMIT) {
    throw new UserFacingError(`${label} must be a whole number.`);
  }
  return value;
}

function readRate(value: unknown, label: string, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) {
    throw new UserFacingError(`${label} must be a number.`);
  }
  return value;
}

function readIso(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || Number.isNaN(Date.parse(value))) {
    throw new UserFacingError(`${label} must be a date.`);
  }
  return new Date(value).toISOString();
}

function parseChannels(value: unknown): WebsiteTrafficChannel[] {
  if (!Array.isArray(value) || value.length > CHANNEL_LIMIT) {
    throw new UserFacingError("ga4.channels must be a short list.");
  }
  return value.map((row, index) => {
    if (!isRecord(row)) throw new UserFacingError(`ga4.channels[${index}] must be an object.`);
    assertOnly(row, CHANNEL_FIELDS, `ga4.channels[${index}]`);
    return {
      channel: readLabel(row.channel, `ga4.channels[${index}].channel`),
      sessions: readCount(row.sessions, `ga4.channels[${index}].sessions`),
      users: readCount(row.users, `ga4.channels[${index}].users`),
    };
  });
}

function parsePages(value: unknown): WebsiteTrafficPage[] {
  if (!Array.isArray(value) || value.length > PAGE_LIMIT) {
    throw new UserFacingError("ga4.topPages must be a short list.");
  }
  return value.map((row, index) => {
    if (!isRecord(row)) throw new UserFacingError(`ga4.topPages[${index}] must be an object.`);
    assertOnly(row, PAGE_FIELDS, `ga4.topPages[${index}]`);
    return {
      path: readLabel(row.path, `ga4.topPages[${index}].path`, PATH_LIMIT),
      views: readCount(row.views, `ga4.topPages[${index}].views`),
      users: readCount(row.users, `ga4.topPages[${index}].users`),
    };
  });
}

function parseQueries(value: unknown): WebsiteTrafficQuery[] {
  if (!Array.isArray(value) || value.length > QUERY_ROW_LIMIT) {
    throw new UserFacingError("searchConsole.topQueries must be a short list.");
  }
  return value.map((row, index) => {
    if (!isRecord(row)) throw new UserFacingError(`searchConsole.topQueries[${index}] must be an object.`);
    assertOnly(row, QUERY_FIELDS, `searchConsole.topQueries[${index}]`);
    return {
      query: readLabel(row.query, `searchConsole.topQueries[${index}].query`, QUERY_LIMIT),
      clicks: readCount(row.clicks, `searchConsole.topQueries[${index}].clicks`),
      impressions: readCount(row.impressions, `searchConsole.topQueries[${index}].impressions`),
    };
  });
}

function parseGa4(value: unknown): WebsiteTrafficGa4 {
  if (!isRecord(value)) throw new UserFacingError("ga4 must be an object.");
  assertOnly(value, GA4_FIELDS, "ga4");
  if (!isRecord(value.realLeads)) throw new UserFacingError("ga4.realLeads must be an object.");
  assertOnly(value.realLeads, LEAD_FIELDS, "ga4.realLeads");
  const ga4: WebsiteTrafficGa4 = {
    activeUsers: readCount(value.activeUsers, "ga4.activeUsers"),
    newUsers: readCount(value.newUsers, "ga4.newUsers"),
    sessions: readCount(value.sessions, "ga4.sessions"),
    pageviews: readCount(value.pageviews, "ga4.pageviews"),
    realLeads: {
      total: readCount(value.realLeads.total, "ga4.realLeads.total"),
      formSubmits: readCount(value.realLeads.formSubmits, "ga4.realLeads.formSubmits"),
      clickToCalls: readCount(value.realLeads.clickToCalls, "ga4.realLeads.clickToCalls"),
    },
    channels: parseChannels(value.channels),
    topPages: parsePages(value.topPages),
  };
  if ("contactPageViews" in value && value.contactPageViews != null) {
    ga4.contactPageViews = readCount(value.contactPageViews, "ga4.contactPageViews");
  }
  return ga4;
}

function parseEmergencyChannels(value: unknown): EmergencyVinylChannel[] {
  if (!Array.isArray(value) || value.length > CHANNEL_LIMIT) {
    throw new UserFacingError("fdcemergency.ga4.channels must be a short list.");
  }
  return value.map((row, index) => {
    if (!isRecord(row)) throw new UserFacingError(`fdcemergency.ga4.channels[${index}] must be an object.`);
    assertOnly(row, EMERGENCY_CHANNEL_FIELDS, `fdcemergency.ga4.channels[${index}]`);
    const channel: EmergencyVinylChannel = {
      channel: readLabel(row.channel, `fdcemergency.ga4.channels[${index}].channel`),
      sessions: readCount(row.sessions, `fdcemergency.ga4.channels[${index}].sessions`),
    };
    if ("users" in row && row.users != null) {
      channel.users = readCount(row.users, `fdcemergency.ga4.channels[${index}].users`);
    }
    return channel;
  });
}

export function parseEmergencyVinylSnapshot(input: unknown): EmergencyVinylSnapshot {
  if (!isRecord(input)) throw new UserFacingError("fdcemergency must be an object.");
  assertOnly(input, EMERGENCY_FIELDS, "fdcemergency");
  if (!isRecord(input.ga4)) throw new UserFacingError("fdcemergency.ga4 must be an object.");
  assertOnly(input.ga4, EMERGENCY_GA4_FIELDS, "fdcemergency.ga4");
  const snapshot: EmergencyVinylSnapshot = {
    updatedAt: readIso(input.updatedAt, "fdcemergency.updatedAt"),
    periodLabel: readLabel(input.periodLabel, "fdcemergency.periodLabel"),
    ga4: {
      activeUsers: readCount(input.ga4.activeUsers, "fdcemergency.ga4.activeUsers"),
      sessions: readCount(input.ga4.sessions, "fdcemergency.ga4.sessions"),
      clicks: readCount(input.ga4.clicks, "fdcemergency.ga4.clicks"),
      addToCarts: readCount(input.ga4.addToCarts, "fdcemergency.ga4.addToCarts"),
      purchases: readCount(input.ga4.purchases, "fdcemergency.ga4.purchases"),
      channels: parseEmergencyChannels(input.ga4.channels),
    },
  };
  if ("propertyId" in input && input.propertyId != null) {
    snapshot.propertyId = readLabel(input.propertyId, "fdcemergency.propertyId");
  }
  if ("measurementId" in input && input.measurementId != null) {
    snapshot.measurementId = readLabel(input.measurementId, "fdcemergency.measurementId");
  }
  return snapshot;
}

function parseSearchConsole(value: unknown): WebsiteTrafficSearchConsole {
  if (!isRecord(value)) throw new UserFacingError("searchConsole must be an object.");
  assertOnly(value, SEARCH_FIELDS, "searchConsole");
  return {
    periodLabel: readLabel(value.periodLabel, "searchConsole.periodLabel"),
    clicks: readCount(value.clicks, "searchConsole.clicks"),
    impressions: readCount(value.impressions, "searchConsole.impressions"),
    ctr: readRate(value.ctr, "searchConsole.ctr", 100),
    avgPosition: readRate(value.avgPosition, "searchConsole.avgPosition", 1000),
    topQueries: parseQueries(value.topQueries),
  };
}

export function parseWebsiteTrafficSnapshot(input: unknown): WebsiteTrafficSnapshot {
  if (!isRecord(input)) throw new UserFacingError("The snapshot must be a JSON object.");
  assertOnly(input, TOP_FIELDS, "Snapshot");
  const snapshot: WebsiteTrafficSnapshot = {
    updatedAt: readIso(input.updatedAt, "updatedAt"),
    periodLabel: readLabel(input.periodLabel, "periodLabel"),
    ga4: parseGa4(input.ga4),
  };
  if ("searchConsole" in input && input.searchConsole != null) {
    snapshot.searchConsole = parseSearchConsole(input.searchConsole);
  }
  if ("fdcemergency" in input && input.fdcemergency != null) {
    snapshot.fdcemergency = parseEmergencyVinylSnapshot(input.fdcemergency);
  }
  return snapshot;
}

/** SHA-256 both sides so timingSafeEqual always sees equal-length buffers. */
export function websiteTrafficTokensEqual(provided: string, expected: string): boolean {
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export function websiteTrafficIngestToken(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return (env.WEBSITE_TRAFFIC_INGEST_TOKEN || env.WIDGET_API_TOKEN || "").trim();
}

export function websiteTrafficAuthStatus(header: string | null, secret: string | undefined): WebsiteTrafficAuthStatus {
  const expected = secret?.trim() ?? "";
  const token = header?.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!expected || !token || !websiteTrafficTokensEqual(token, expected)) return "unauthorized";
  return "ok";
}

export async function loadWebsiteTrafficSnapshot(
  cache: WebsiteTrafficStore = store,
): Promise<WebsiteTrafficSnapshot | null> {
  const raw = await cache.get(WEBSITE_TRAFFIC_SNAPSHOT_KEY);
  if (!raw) return null;
  try {
    return parseWebsiteTrafficSnapshot(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/** fdcav.com snapshot when one is stored, plus fdcemergency.com from storage or the verified seed. */
export async function loadWebsiteTrafficBundle(
  cache: WebsiteTrafficStore = store,
): Promise<WebsiteTrafficBundle> {
  const snapshot = await loadWebsiteTrafficSnapshot(cache);
  return {
    snapshot,
    fdcemergency: snapshot?.fdcemergency ?? EMERGENCY_VINYL_SEED,
  };
}

export async function saveWebsiteTrafficSnapshot(
  snapshot: WebsiteTrafficSnapshot,
  cache: WebsiteTrafficStore = store,
): Promise<void> {
  const existing = await loadWebsiteTrafficSnapshot(cache);
  const next: WebsiteTrafficSnapshot = {
    ...snapshot,
    fdcemergency: snapshot.fdcemergency ?? existing?.fdcemergency ?? EMERGENCY_VINYL_SEED,
  };
  await cache.set(WEBSITE_TRAFFIC_SNAPSHOT_KEY, JSON.stringify(next));
}
