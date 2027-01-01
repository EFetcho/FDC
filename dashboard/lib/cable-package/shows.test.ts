import assert from "node:assert/strict";
import test from "node:test";
import { ORDER_STATUS } from "../warehouse/orders.ts";
import { CABLE_LIST_KEY, type CableCache } from "./show-cache.ts";
import { listConfirmedShows, loadShowDetail, showDateKey, stillUpcoming } from "./shows.ts";
import type { ShowSummary } from "./types.ts";

const TODAY_EVENING = new Date("2027-01-01T04:30:00.000Z"); // 11:30 PM on Dec 31 in Indianapolis

function show(partial: Partial<ShowSummary> & Pick<ShowSummary, "orderId">): ShowSummary {
  return {
    orderName: partial.orderName ?? `Order ${partial.orderId}`,
    eventId: partial.eventId ?? partial.orderId,
    eventName: partial.eventName ?? `Event ${partial.orderId}`,
    client: "Client",
    statusLabel: "Confirmed",
    dateBegin: "",
    dateEnd: "",
    leavesAt: "",
    returnAt: "",
    total: null,
    locked: false,
    venue: "",
    ...partial,
  };
}

function memoryCache(): CableCache & { writes: string[] } {
  const kv = new Map<string, string>();
  const writes: string[] = [];
  return {
    writes,
    async get(key) {
      return kv.get(key) ?? null;
    },
    async set(key, value) {
      writes.push(key);
      kv.set(key, value);
    },
    async del(key) {
      kv.delete(key);
    },
    async setNx(key, value) {
      if (kv.has(key)) return false;
      kv.set(key, value);
      return true;
    },
  };
}

test("show dates use the Indianapolis day, not the UTC slice", () => {
  assert.equal(showDateKey("2027-01-01T04:30:00.000Z"), "2026-12-31");
  assert.equal(showDateKey("2026-12-31"), "2026-12-31");
});

test("a show stays listed after gear leaves if the event is still ahead", () => {
  const upcoming = show({
    orderId: "1",
    leavesAt: "2026-12-20T13:00:00.000Z",
    dateEnd: "2027-01-05",
  });
  assert.equal(stillUpcoming(upcoming, "2026-12-31"), true);
  const ended = show({ orderId: "2", dateEnd: "2026-12-30", returnAt: "2026-12-30" });
  assert.equal(stillUpcoming(ended, "2026-12-31"), false);
});

test("the cable show list keeps upcoming events and does not stop at 60", async () => {
  const rows = Array.from({ length: 62 }, (_, index) => ({
    id: String(index + 1),
    name: `Order ${index + 1}`,
    status_id: ORDER_STATUS.confirmed,
    event: index + 1,
    schedule_dates: { leaves: "2026-12-20", return: "2027-01-06" },
  }));
  rows.push({
    id: "old",
    name: "Old order",
    status_id: ORDER_STATUS.confirmed,
    event: 900,
    schedule_dates: { leaves: "2026-12-01", return: "2026-12-02" },
  });
  const result = await listConfirmedShows({
    now: () => TODAY_EVENING,
    list: async (path) => (path === "/orders" ? rows : []),
    get: async (url) => {
      const id = url.split("/").pop() ?? "";
      if (id === "900") return { status: 200, body: { name: "Past show", date_begin: "2026-12-01", date_end: "2026-12-02" } };
      return { status: 200, body: { name: `Event ${id}`, date_begin: "2027-01-04", date_end: "2027-01-05" } };
    },
  });
  assert.equal(result.sample, false);
  assert.equal(result.shows.length, 62);
  assert.equal(result.shows.some((item) => item.orderId === "old"), false);
  assert.equal(result.shows[0]?.dateEnd, "2027-01-05");
});

test("a saved cable show list returns without calling Lasso again", async () => {
  const cache = memoryCache();
  let orderCalls = 0;
  const pending: Array<() => Promise<void>> = [];
  const loader = {
    cache,
    now: () => TODAY_EVENING,
    list: async (path: string) => {
      if (path !== "/orders") return [];
      orderCalls += 1;
      return [
        {
          id: "11",
          name: "Gala",
          status_id: ORDER_STATUS.confirmed,
          event: 11,
          schedule_dates: { return: "2027-01-06" },
        },
      ];
    },
    get: async () => ({ status: 200, body: { name: "Gala", date_begin: "2027-01-05", date_end: "2027-01-05" } }),
    defer: (work: () => Promise<void>) => {
      pending.push(work);
    },
  };
  const first = await listConfirmedShows(loader);
  assert.equal(orderCalls, 1);
  assert.equal(first.shows[0]?.eventName, "Gala");
  const second = await listConfirmedShows(loader);
  assert.equal(orderCalls, 1);
  assert.equal(second.shows[0]?.orderId, "11");
  assert.equal(pending.length, 1);
  assert.equal(cache.writes.includes(CABLE_LIST_KEY), true);
});

test("opening a cached show does not reload Lasso line items", async () => {
  const cache = memoryCache();
  let lineCalls = 0;
  const pending: Array<() => Promise<void>> = [];
  const loader = {
    cache,
    list: async (path: string) => {
      if (path === "/order_groups") return [{ id: 3, name: "Ballroom 40' x 30' x 12'", order: "77" }];
      if (path === "/order_line_items") {
        lineCalls += 1;
        return [{ id: 1, order: "77", product: 9, product_name: "QSC K8.2 8\" Powered Active Speaker", quantity: 2, order_group: 3 }];
      }
      return [];
    },
    get: async (url: string) => {
      if (url.includes("/orders/77")) {
        return { status: 200, body: { id: 77, name: "Gala", status_id: ORDER_STATUS.confirmed, event: 77 } };
      }
      return { status: 200, body: { name: "Gala", date_begin: "2027-01-05", date_end: "2027-01-05" } };
    },
    defer: (work: () => Promise<void>) => {
      pending.push(work);
    },
  };
  const first = await loadShowDetail("77", loader);
  assert.equal(lineCalls, 1);
  assert.equal(first.rooms.length > 0, true);
  const second = await loadShowDetail("77", loader);
  assert.equal(lineCalls, 1);
  assert.equal(second.show.eventName, "Gala");
  assert.equal(pending.length, 1);
});
