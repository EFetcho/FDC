import assert from "node:assert/strict";
import test from "node:test";
import { UserFacingError } from "./errors.ts";
import { store } from "./store.ts";
import {
  formatLeadBreakdown,
  formatSearchCtr,
  formatWebsiteTrafficCount,
  formatWebsiteTrafficUpdated,
} from "./website-traffic-format.ts";
import {
  loadWebsiteTrafficSnapshot,
  parseWebsiteTrafficSnapshot,
  saveWebsiteTrafficSnapshot,
  WEBSITE_TRAFFIC_SNAPSHOT_KEY,
  websiteTrafficAuthStatus,
  websiteTrafficIngestToken,
  websiteTrafficTokensEqual,
  type WebsiteTrafficSnapshot,
  type WebsiteTrafficStore,
} from "./website-traffic.ts";

function sampleSnapshot(overrides: Partial<WebsiteTrafficSnapshot> = {}): WebsiteTrafficSnapshot {
  return {
    updatedAt: "2026-12-28T15:00:00.000Z",
    periodLabel: "Last 30 days",
    ga4: {
      activeUsers: 810,
      newUsers: 640,
      sessions: 885,
      pageviews: 1355,
      realLeads: { total: 13, formSubmits: 8, clickToCalls: 5 },
      contactPageViews: 42,
      channels: [
        { channel: "Paid Search", sessions: 310, users: 280 },
        { channel: "Direct", sessions: 240, users: 220 },
        { channel: "Organic Search", sessions: 210, users: 195 },
        { channel: "Referral", sessions: 125, users: 115 },
      ],
      topPages: [
        { path: "/", views: 420, users: 310 },
        { path: "/contact", views: 180, users: 140 },
        { path: "/services", views: 150, users: 120 },
        { path: "/about", views: 95, users: 80 },
        { path: "/events", views: 70, users: 55 },
      ],
    },
    searchConsole: {
      periodLabel: "Last 28 days",
      clicks: 186,
      impressions: 4200,
      ctr: 0.044,
      avgPosition: 12.4,
      topQueries: [
        { query: "fdc event technology", clicks: 42, impressions: 310 },
        { query: "fort wayne av rental", clicks: 28, impressions: 260 },
        { query: "event production indianapolis", clicks: 17, impressions: 190 },
      ],
    },
    ...overrides,
  };
}

function memoryStore(): WebsiteTrafficStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async set(key, value) {
      data.set(key, value);
    },
  };
}

test("snapshot validation accepts a complete payload and optional search console", () => {
  const parsed = parseWebsiteTrafficSnapshot(sampleSnapshot());
  assert.equal(parsed.ga4.activeUsers, 810);
  assert.equal(parsed.ga4.realLeads.total, 13);
  assert.equal(parsed.searchConsole?.clicks, 186);
  const withoutSearch = parseWebsiteTrafficSnapshot({
    updatedAt: "2026-12-28T15:00:00.000Z",
    periodLabel: "Last 30 days",
    ga4: sampleSnapshot().ga4,
  });
  assert.equal(withoutSearch.searchConsole, undefined);
});

test("snapshot validation rejects missing fields, bad counts, and unknown keys", () => {
  assert.throws(() => parseWebsiteTrafficSnapshot(null), UserFacingError);
  assert.throws(() => parseWebsiteTrafficSnapshot({ periodLabel: "Last 30 days" }), UserFacingError);
  assert.throws(
    () => parseWebsiteTrafficSnapshot({ ...sampleSnapshot(), extra: true }),
    (error: unknown) => error instanceof UserFacingError && error.message.includes("unknown field"),
  );
  assert.throws(
    () =>
      parseWebsiteTrafficSnapshot({
        ...sampleSnapshot(),
        ga4: { ...sampleSnapshot().ga4, activeUsers: -1 },
      }),
    UserFacingError,
  );
  assert.throws(
    () =>
      parseWebsiteTrafficSnapshot({
        ...sampleSnapshot(),
        ga4: { ...sampleSnapshot().ga4, sessions: 12.5 },
      }),
    UserFacingError,
  );
  assert.throws(
    () => parseWebsiteTrafficSnapshot({ ...sampleSnapshot(), updatedAt: "not-a-date" }),
    UserFacingError,
  );
});

test("bearer auth rejects a missing or wrong token and accepts the ingest secret", () => {
  assert.equal(websiteTrafficAuthStatus(null, "traffic-secret"), "unauthorized");
  assert.equal(websiteTrafficAuthStatus("Bearer nope", "traffic-secret"), "unauthorized");
  assert.equal(websiteTrafficAuthStatus("Bearer traffic-secret", undefined), "unauthorized");
  assert.equal(websiteTrafficAuthStatus("Bearer traffic-secret", "   "), "unauthorized");
  assert.equal(websiteTrafficAuthStatus("Bearer traffic-secret", "traffic-secret"), "ok");
  assert.equal(websiteTrafficAuthStatus("bearer traffic-secret", "traffic-secret"), "ok");
  assert.equal(websiteTrafficTokensEqual("abc", "abc"), true);
  assert.equal(websiteTrafficTokensEqual("abc", "abcd"), false);
});

test("ingest token prefers WEBSITE_TRAFFIC_INGEST_TOKEN and falls back to WIDGET_API_TOKEN", () => {
  assert.equal(
    websiteTrafficIngestToken({
      WEBSITE_TRAFFIC_INGEST_TOKEN: " dedicated ",
      WIDGET_API_TOKEN: "widget",
    }),
    "dedicated",
  );
  assert.equal(websiteTrafficIngestToken({ WIDGET_API_TOKEN: "widget-secret" }), "widget-secret");
  assert.equal(websiteTrafficIngestToken({}), "");
});

test("redis helpers write and read the snapshot under the website traffic key", async () => {
  const cache = memoryStore();
  assert.equal(await loadWebsiteTrafficSnapshot(cache), null);
  const snapshot = parseWebsiteTrafficSnapshot(sampleSnapshot());
  await saveWebsiteTrafficSnapshot(snapshot, cache);
  assert.equal(cache.data.has(WEBSITE_TRAFFIC_SNAPSHOT_KEY), true);
  const loaded = await loadWebsiteTrafficSnapshot(cache);
  assert.deepEqual(loaded, snapshot);

  await cache.set(WEBSITE_TRAFFIC_SNAPSHOT_KEY, "{not-json");
  assert.equal(await loadWebsiteTrafficSnapshot(cache), null);
});

test("store-backed helpers persist through the existing key-value store", async () => {
  const previous = await store.get(WEBSITE_TRAFFIC_SNAPSHOT_KEY);
  try {
    await store.set(WEBSITE_TRAFFIC_SNAPSHOT_KEY, "");
    const snapshot = parseWebsiteTrafficSnapshot(sampleSnapshot());
    await saveWebsiteTrafficSnapshot(snapshot);
    const loaded = await loadWebsiteTrafficSnapshot();
    assert.equal(loaded?.ga4.sessions, 885);
    assert.equal(loaded?.ga4.pageviews, 1355);
  } finally {
    if (previous == null) await store.del(WEBSITE_TRAFFIC_SNAPSHOT_KEY);
    else await store.set(WEBSITE_TRAFFIC_SNAPSHOT_KEY, previous);
  }
});

test("card formatters keep the lead subtitle and search CTR readable", () => {
  assert.equal(formatWebsiteTrafficCount(1355), "1,355");
  assert.equal(formatLeadBreakdown({ total: 13, formSubmits: 8, clickToCalls: 5 }), "8 forms · 5 calls");
  assert.equal(formatSearchCtr(0.044), "4.4%");
  assert.equal(
    formatWebsiteTrafficUpdated("2026-12-28T15:00:00.000Z", new Date("2026-12-28T15:12:00.000Z")),
    "Updated 12 min ago",
  );
});

test("snapshot ingest route rejects missing and wrong tokens, and writes a valid payload", async () => {
  const previousDedicated = process.env.WEBSITE_TRAFFIC_INGEST_TOKEN;
  const previousWidget = process.env.WIDGET_API_TOKEN;
  const previousStored = await store.get(WEBSITE_TRAFFIC_SNAPSHOT_KEY);
  const { POST } = await import("../app/api/website-traffic/snapshot/route.ts");
  try {
    delete process.env.WEBSITE_TRAFFIC_INGEST_TOKEN;
    delete process.env.WIDGET_API_TOKEN;
    const unconfigured = await POST(
      new Request("http://localhost/api/website-traffic/snapshot", {
        method: "POST",
        headers: { authorization: "Bearer anything", "content-type": "application/json" },
        body: JSON.stringify(sampleSnapshot()),
      }),
    );
    assert.equal(unconfigured.status, 401);

    process.env.WEBSITE_TRAFFIC_INGEST_TOKEN = "traffic-test-secret";
    const missing = await POST(
      new Request("http://localhost/api/website-traffic/snapshot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sampleSnapshot()),
      }),
    );
    assert.equal(missing.status, 401);

    const wrong = await POST(
      new Request("http://localhost/api/website-traffic/snapshot", {
        method: "POST",
        headers: { authorization: "Bearer other-secret", "content-type": "application/json" },
        body: JSON.stringify(sampleSnapshot()),
      }),
    );
    assert.equal(wrong.status, 401);

    const invalid = await POST(
      new Request("http://localhost/api/website-traffic/snapshot", {
        method: "POST",
        headers: { authorization: "Bearer traffic-test-secret", "content-type": "application/json" },
        body: JSON.stringify({ periodLabel: "Last 30 days" }),
      }),
    );
    assert.equal(invalid.status, 400);

    const ok = await POST(
      new Request("http://localhost/api/website-traffic/snapshot", {
        method: "POST",
        headers: { authorization: "Bearer traffic-test-secret", "content-type": "application/json" },
        body: JSON.stringify(sampleSnapshot()),
      }),
    );
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as { ok?: boolean; updatedAt?: string };
    assert.equal(body.ok, true);
    assert.equal(body.updatedAt, "2026-12-28T15:00:00.000Z");
    const loaded = await loadWebsiteTrafficSnapshot();
    assert.equal(loaded?.ga4.activeUsers, 810);
  } finally {
    if (previousDedicated === undefined) delete process.env.WEBSITE_TRAFFIC_INGEST_TOKEN;
    else process.env.WEBSITE_TRAFFIC_INGEST_TOKEN = previousDedicated;
    if (previousWidget === undefined) delete process.env.WIDGET_API_TOKEN;
    else process.env.WIDGET_API_TOKEN = previousWidget;
    if (previousStored == null) await store.del(WEBSITE_TRAFFIC_SNAPSHOT_KEY);
    else await store.set(WEBSITE_TRAFFIC_SNAPSHOT_KEY, previousStored);
  }
});
