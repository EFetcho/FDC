import assert from "node:assert/strict";
import test from "node:test";
import {
  DASHBOARD_FRESH_TTL,
  dashboardFreshKey,
  dashboardStaleKey,
  loadCachedDashboard,
  loadDashboard,
  type DashboardCache,
  type DashboardLoaders,
} from "./dashboard.ts";
import { UserFacingError } from "./errors.ts";
import { GOOGLE_RATE_LIMITED } from "./google.ts";
import type { FollowUpItem, Session } from "./types.ts";

const SESSION: Session = {
  email: "eric@firstduecom.com",
  name: "Eric",
  stage: "full",
  demo: false,
  exp: Date.now() + 60_000,
};

function followUp(id: string): FollowUpItem {
  return {
    id,
    from: "Alex",
    email: "alex@example.com",
    subject: `Follow-up ${id}`,
    snippet: "",
    dateLabel: "Today",
    link: "https://mail.google.com",
  };
}

function memoryCache(): DashboardCache & { writes: { key: string; ttl?: number }[] } {
  const kv = new Map<string, string>();
  const writes: { key: string; ttl?: number }[] = [];
  return {
    writes,
    async get(key) {
      return kv.get(key) ?? null;
    },
    async set(key, value, ttl) {
      writes.push({ key, ttl });
      kv.set(key, value);
    },
    async setNx(key, value) {
      if (kv.has(key)) return false;
      kv.set(key, value);
      return true;
    },
    async del(key) {
      kv.delete(key);
    },
  };
}

function loaders(followUps: FollowUpItem[], failFollowUps = false): DashboardLoaders {
  return {
    loadCalendar: async () => ({ days: [], count: 0 }),
    loadTasks: async () => [],
    loadDrafts: async () => [],
    loadFollowUps: async () => {
      if (failFollowUps) throw new UserFacingError(GOOGLE_RATE_LIMITED, 429);
      return followUps;
    },
  };
}

test("dashboard cache serves the saved payload and refreshes behind it", async () => {
  const cache = memoryCache();
  const pending: Array<() => Promise<void>> = [];
  let loads = 0;
  const tracking: DashboardLoaders = {
    ...loaders([followUp("1")]),
    loadFollowUps: async () => {
      loads += 1;
      return [followUp(String(loads))];
    },
  };
  const first = await loadCachedDashboard(SESSION, {
    cache,
    loaders: tracking,
    defer: (work) => pending.push(work),
  });
  assert.equal(first.followups.items[0]?.id, "1");
  assert.equal(loads, 1);
  const second = await loadCachedDashboard(SESSION, {
    cache,
    loaders: tracking,
    defer: (work) => pending.push(work),
  });
  assert.equal(loads, 1);
  assert.equal(second.followups.items[0]?.id, "1");
  assert.equal(pending.length, 1);
  assert.equal(cache.writes.find((entry) => entry.key === dashboardFreshKey(SESSION.email))?.ttl, DASHBOARD_FRESH_TTL);
  await pending[0]!();
  const third = await loadCachedDashboard(SESSION, {
    cache,
    loaders: tracking,
    defer: (work) => pending.push(work),
  });
  assert.equal(third.followups.items[0]?.id, "2");
});

test("a Gmail rate-limit keeps the last follow-ups and shows a warning", async () => {
  const cache = memoryCache();
  await loadCachedDashboard(SESSION, { cache, loaders: loaders([followUp("keep")]), defer: () => undefined });
  await cache.del(dashboardFreshKey(SESSION.email));
  const kept = await loadCachedDashboard(SESSION, {
    cache,
    loaders: loaders([], true),
    refresh: true,
  });
  assert.equal(kept.followups.items[0]?.id, "keep");
  assert.match(kept.followups.error ?? "", /rate-limited/);
  assert.match(kept.followups.error ?? "", /last saved follow-ups/);
  const stale = await cache.get(dashboardStaleKey(SESSION.email));
  assert.ok(stale);
});

test("loadDashboard still returns other sections when one source fails", async () => {
  const data = await loadDashboard(SESSION, {
    loadCalendar: async () => {
      throw new Error("calendar down");
    },
    loadTasks: async () => [{ id: "t1", content: "Pack", overdue: false, priority: 1 }],
    loadDrafts: async () => [],
    loadFollowUps: async () => [followUp("1")],
  });
  assert.equal(data.calendar.days.length, 0);
  assert.ok(data.calendar.error);
  assert.equal(data.tasks.items[0]?.content, "Pack");
  assert.equal(data.followups.items.length, 1);
});
