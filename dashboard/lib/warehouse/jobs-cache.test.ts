import assert from "node:assert/strict";
import test from "node:test";
import { store } from "../store.ts";
import { dateKey, zonedDateTime } from "../time.ts";
import { ORDER_STATUS, type JobKind } from "./orders.ts";
import { clearOrderCache, clearProductCache, jobListCacheKey, loadJob, loadJobList, refreshWarehouseLists, type JobLoader } from "./jobs.ts";
import { invalidateOrderLines } from "./line-cache.ts";
import { sendWarehouseAdd } from "./warehouse-adds.ts";

const NOW = new Date("2026-12-07T16:00:00.000Z");
const TODAY = "2026-12-07";

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

let tail = Promise.resolve();
function solo(run: () => Promise<void>): Promise<void> {
  const next = tail.then(run, run);
  tail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function rawOrder(id: string, eventId: string, status: number, day: string | null) {
  return {
    id,
    name: `Order ${id}`,
    status_id: status,
    event: Number(eventId),
    client_name: "Raw Client",
    schedule_dates: day ? { prep_start: zonedDateTime(day, 9).toISOString() } : {},
  };
}

async function forgetNames(eventIds: string[]) {
  await Promise.all(
    eventIds.flatMap((id) => [store.del(`warehouse:lasso:events:v1:${id}`), store.del(`warehouse:lasso:clients:v1:${id}`)]),
  );
}

test("sample lists do not call Lasso", () =>
  solo(async () => {
    const previous = process.env.LASSO_API_KEY;
    delete process.env.LASSO_API_KEY;
    let calls = 0;
    try {
      const list = await loadJobList("pull", true, false, {
        list: async () => {
          calls += 1;
          return [];
        },
        get: async () => {
          calls += 1;
          return null;
        },
      });
      assert.equal(list.sample, true);
      assert.equal(calls, 0);
      assert.ok(list.groups.some((group) => group.jobs.length > 0));
    } finally {
      restore("LASSO_API_KEY", previous);
    }
  }));

test("visible jobs are the only names looked up, and those lookups overlap", () =>
  solo(async () => {
    const previous = process.env.LASSO_API_KEY;
    process.env.LASSO_API_KEY = "test-key";
    assert.equal(dateKey(NOW), TODAY);
    const visible = [
      rawOrder("1", "8101", ORDER_STATUS.confirmed, TODAY),
      rawOrder("2", "8102", ORDER_STATUS.confirmed, "2026-12-08"),
      rawOrder("3", "8103", ORDER_STATUS.confirmed, "2026-12-09"),
      rawOrder("4", "8104", ORDER_STATUS.confirmed, "2026-12-20"),
    ];
    const hidden = [
      rawOrder("q1", "8201", ORDER_STATUS.quoting, TODAY),
      rawOrder("q2", "8202", ORDER_STATUS.quoting, TODAY),
      ...Array.from({ length: 8 }, (_, index) => rawOrder(`c${index}`, `${8300 + index}`, ORDER_STATUS.cancelled, TODAY)),
      ...Array.from({ length: 8 }, (_, index) => rawOrder(`d${index}`, `${8400 + index}`, ORDER_STATUS.completed, TODAY)),
      ...Array.from({ length: 8 }, (_, index) => rawOrder(`p${index}`, `${8500 + index}`, ORDER_STATUS.confirmed, "2026-12-01")),
      rawOrder("nodate", "8600", ORDER_STATUS.confirmed, null),
    ];
    const hiddenIds = hidden.map((order) => String(order.event));
    const urls: string[] = [];
    let active = 0;
    let maxActive = 0;
    try {
      await clearOrderCache();
      await forgetNames([...visible.map((order) => String(order.event)), ...hiddenIds]);
      const list = await loadJobList("pull", false, false, {
        now: () => NOW,
        list: async (path) => (path === "/orders" ? [...visible, ...hidden] : []),
        get: async (url) => {
          urls.push(url);
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 30));
          active -= 1;
          const id = url.split("/").pop() ?? "";
          return { status: 200, body: { name: `Event ${id}`, client: { id: 7, name: "Named Client" } } };
        },
        defer: () => undefined,
      });
      const shown = list.groups.flatMap((group) => group.jobs);
      assert.equal(shown.length, visible.length);
      assert.equal(urls.length, shown.length);
      assert.equal(urls.length, visible.length);
      assert.deepEqual(
        shown.map((job) => job.name).sort(),
        visible.map((order) => `Event ${order.event}`).sort(),
      );
      assert.equal(shown.every((job) => job.client === "Named Client"), true);
      for (const id of hiddenIds) assert.equal(urls.some((url) => url.endsWith(`/events/${id}`)), false);
      assert.equal(urls.some((url) => url.includes("/clients/")), false);
      assert.ok(maxActive > 1);
      assert.ok(maxActive <= 8);
    } finally {
      await clearOrderCache();
      restore("LASSO_API_KEY", previous);
    }
  }));

test("All includes unconfirmed quotes and still drops completed and cancelled", () =>
  solo(async () => {
    const previous = process.env.LASSO_API_KEY;
    process.env.LASSO_API_KEY = "test-key";
    const rows = [
      rawOrder("1", "8101", ORDER_STATUS.confirmed, TODAY),
      rawOrder("q1", "8201", ORDER_STATUS.quoting, TODAY),
      rawOrder("c1", "8301", ORDER_STATUS.cancelled, TODAY),
      rawOrder("d1", "8401", ORDER_STATUS.completed, TODAY),
    ];
    const urls: string[] = [];
    try {
      await clearOrderCache();
      await forgetNames(["8101", "8201", "8301", "8401"]);
      const list = await loadJobList("pull", true, false, {
        now: () => NOW,
        list: async (path) => (path === "/orders" ? rows : []),
        get: async (url) => {
          urls.push(url);
          const id = url.split("/").pop() ?? "";
          return { status: 200, body: { name: `Event ${id}`, client: { id: 7, name: "Named Client" } } };
        },
        defer: () => undefined,
      });
      const shown = list.groups.flatMap((group) => group.jobs);
      assert.deepEqual(
        shown.map((job) => job.orderId).sort(),
        ["1", "q1"],
      );
      assert.equal(shown.find((job) => job.orderId === "1")?.statusLabel, "Confirmed");
      assert.equal(shown.find((job) => job.orderId === "q1")?.statusLabel, "Quoting");
      assert.equal(shown.find((job) => job.orderId === "q1")?.statusId, ORDER_STATUS.quoting);
      assert.equal(urls.some((url) => url.endsWith("/events/8201")), true);
      assert.equal(urls.some((url) => url.endsWith("/events/8301")), false);
      assert.equal(urls.some((url) => url.endsWith("/events/8401")), false);
    } finally {
      await clearOrderCache();
      restore("LASSO_API_KEY", previous);
    }
  }));

test("a saved job list returns immediately and one refresh runs behind it", () =>
  solo(async () => {
    const previous = process.env.LASSO_API_KEY;
    process.env.LASSO_API_KEY = "test-key";
    let orderCalls = 0;
    const base = [
      rawOrder("11", "9101", ORDER_STATUS.confirmed, TODAY),
      rawOrder("12", "9102", ORDER_STATUS.confirmed, "2026-12-08"),
      rawOrder("old", "9199", ORDER_STATUS.cancelled, TODAY),
    ];
    const pending: Array<() => Promise<void>> = [];
    const loader: JobLoader = {
      now: () => NOW,
      list: async (path) => {
        if (path !== "/orders") return [];
        orderCalls += 1;
        const extra = orderCalls > 1 ? [rawOrder("13", "9103", ORDER_STATUS.confirmed, TODAY)] : [];
        return [...base, ...extra];
      },
      get: async (url) => {
        const id = url.split("/").pop() ?? "";
        return { status: 200, body: { name: `Event ${id}`, client: { id: 1, name: "Client" } } };
      },
      defer: (work) => {
        pending.push(work);
      },
    };
    try {
      await clearOrderCache();
      await forgetNames(["9101", "9102", "9103", "9199"]);
      const cold = await loadJobList("pull", false, false, loader);
      assert.equal(orderCalls, 1);
      assert.deepEqual(
        cold.groups.flatMap((group) => group.jobs).map((job) => job.orderId).sort(),
        ["11", "12"],
      );
      assert.equal(pending.length, 0);

      const warm = await loadJobList("pull", false, false, loader);
      assert.equal(orderCalls, 1);
      assert.equal(warm.fetchedAt, cold.fetchedAt);
      assert.deepEqual(
        warm.groups.flatMap((group) => group.jobs).map((job) => job.orderId).sort(),
        ["11", "12"],
      );
      assert.equal(pending.length, 1);

      await loadJobList("pull", false, false, loader);
      assert.equal(pending.length, 1);
      assert.equal(orderCalls, 1);

      await pending[0]!();
      assert.equal(orderCalls, 2);
      await pending[0]!();
      assert.equal(orderCalls, 2);

      const refreshed = await loadJobList("pull", false, false, loader);
      assert.equal(orderCalls, 2);
      assert.deepEqual(
        refreshed.groups.flatMap((group) => group.jobs).map((job) => job.orderId).sort(),
        ["11", "12", "13"],
      );
    } finally {
      for (const work of pending.splice(0)) await work().catch(() => undefined);
      await clearOrderCache();
      restore("LASSO_API_KEY", previous);
    }
  }));

test("a failed manual refresh keeps the last good job list", () =>
  solo(async () => {
    const previous = process.env.LASSO_API_KEY;
    process.env.LASSO_API_KEY = "test-key";
    let fail = false;
    const rows = [rawOrder("41", "9601", ORDER_STATUS.confirmed, TODAY)];
    const loader: JobLoader = {
      now: () => NOW,
      list: async () => {
        if (fail) throw new Error("down");
        return rows;
      },
      get: async (url) => {
        const id = url.split("/").pop() ?? "";
        return { status: 200, body: { name: `Event ${id}`, client: { id: 4, name: "Saved Client" } } };
      },
      defer: () => undefined,
    };
    try {
      await clearOrderCache();
      await store.del("warehouse:joblist:refresh-warning");
      await forgetNames(["9601"]);
      const first = await loadJobList("pull", false, false, loader);
      assert.equal(first.groups[0]?.jobs[0]?.orderId, "41");
      fail = true;
      const refreshed = await refreshWarehouseLists(loader);
      assert.equal(refreshed.ok, false);
      assert.match(refreshed.warning ?? "", /Couldn't refresh, showing copy from /);
      const kept = await loadJobList("pull", false, false, loader);
      assert.equal(kept.groups[0]?.jobs[0]?.orderId, "41");
      assert.equal(kept.groups[0]?.jobs[0]?.name, "Event 9601");
      assert.match(kept.warning ?? "", /Couldn't refresh, showing copy from /);
    } finally {
      await clearOrderCache();
      await store.del("warehouse:joblist:refresh-warning");
      restore("LASSO_API_KEY", previous);
    }
  }));

test("a Lasso error still shows the last saved list", () =>
  solo(async () => {
    const previous = process.env.LASSO_API_KEY;
    process.env.LASSO_API_KEY = "test-key";
    let fail = false;
    const rows = [rawOrder("21", "9301", ORDER_STATUS.confirmed, TODAY)];
    const loader: JobLoader = {
      now: () => NOW,
      list: async () => {
        if (fail) throw new Error("down");
        return rows;
      },
      get: async (url) => {
        const id = url.split("/").pop() ?? "";
        return { status: 200, body: { name: `Event ${id}`, client: { id: 3, name: "Saved Client" } } };
      },
      defer: () => undefined,
    };
    try {
      await clearOrderCache();
      await forgetNames(["9301"]);
      const first = await loadJobList("pull", false, false, loader);
      assert.equal(first.groups[0]?.jobs[0]?.name, "Event 9301");
      fail = true;
      await store.del(jobListCacheKey("pull", false));
      await store.del("warehouse:lasso:orders:v2");
      const warned = await loadJobList("pull", false, false, loader);
      assert.match(warned.warning ?? "", /Showing the last saved list/);
      assert.equal(warned.groups[0]?.jobs[0]?.orderId, "21");

      await store.del(jobListCacheKey("pull", false));
      await store.del("warehouse:lasso:orders:v2");
      await store.del("warehouse:lasso:orders:stale:v2");
      const fromList = await loadJobList("pull", false, false, loader);
      assert.match(fromList.warning ?? "", /Showing the last saved list/);
      assert.equal(fromList.groups[0]?.jobs[0]?.name, "Event 9301");
    } finally {
      await clearOrderCache();
      restore("LASSO_API_KEY", previous);
    }
  }));

test("line items stay cached for a minute and a Lasso write clears them", () =>
  solo(async () => {
    const previousKey = process.env.LASSO_API_KEY;
    const previousWrites = process.env.LASSO_WRITES_ENABLED;
    const previousAdds = process.env.LASSO_WAREHOUSE_ADDS_ENABLED;
    process.env.LASSO_API_KEY = "test-key";
    process.env.LASSO_WRITES_ENABLED = "true";
    process.env.LASSO_WAREHOUSE_ADDS_ENABLED = "true";
    let lineCalls = 0;
    let productCalls = 0;
    let quantity = 2;
    const loader: JobLoader = {
      now: () => NOW,
      list: async (path) => {
        if (path === "/orders") return [rawOrder("77", "9401", ORDER_STATUS.confirmed, TODAY)];
        if (path === "/order_groups") return [{ id: 3, name: "Audio", order: "77" }];
        if (path === "/order_line_items") {
          lineCalls += 1;
          return [{ id: 1, order: "77", product: 9, quantity, order_group: 3 }];
        }
        if (path === "/products") {
          productCalls += 1;
          return [{ id: 9, name: "Speaker" }];
        }
        return [];
      },
      get: async () => ({ status: 200, body: { name: "Event 9401", client: { id: 1, name: "Client" } } }),
      defer: () => undefined,
    };
    try {
      await clearOrderCache();
      await clearProductCache();
      await forgetNames(["9401"]);
      await invalidateOrderLines("77");
      const first = await loadJob("77", loader);
      assert.equal(first?.groups[0]?.lines[0]?.product, "Speaker");
      assert.equal(first?.groups[0]?.lines[0]?.quantity, "2");
      assert.equal(lineCalls, 1);
      assert.equal(productCalls, 1);

      const second = await loadJob("77", loader);
      assert.equal(second?.groups[0]?.lines[0]?.quantity, "2");
      assert.equal(lineCalls, 1);
      assert.equal(productCalls, 1);

      quantity = 4;
      await sendWarehouseAdd(
        { orderId: "77", productId: "9", warehouseId: "947" },
        {
          listGroups: async () => [{ id: 3, name: "Warehouse Adds" }],
          post: async () => ({ status: 201, body: [{ id: 501 }] }),
          get: async () => ({ status: 200, body: { id: 501 } }),
        },
      );
      const third = await loadJob("77", loader);
      assert.equal(lineCalls, 2);
      assert.equal(productCalls, 1);
      assert.equal(third?.groups[0]?.lines[0]?.quantity, "4");
    } finally {
      await clearOrderCache();
      await clearProductCache();
      await invalidateOrderLines("77");
      restore("LASSO_API_KEY", previousKey);
      restore("LASSO_WRITES_ENABLED", previousWrites);
      restore("LASSO_WAREHOUSE_ADDS_ENABLED", previousAdds);
    }
  }));

test("pull and return lists do not share a cache", () =>
  solo(async () => {
    const previous = process.env.LASSO_API_KEY;
    process.env.LASSO_API_KEY = "test-key";
    const rows = [
      rawOrder("31", "9501", ORDER_STATUS.confirmed, TODAY),
    ];
    rows[0] = {
      ...rows[0],
      schedule_dates: {
        prep_start: zonedDateTime(TODAY, 9).toISOString(),
        return: zonedDateTime("2026-12-08", 16).toISOString(),
      },
    };
    let calls = 0;
    const loader: JobLoader = {
      now: () => NOW,
      list: async () => {
        calls += 1;
        return rows;
      },
      get: async () => ({ status: 200, body: { name: "Event 9501", client: { id: 1, name: "Client" } } }),
      defer: () => undefined,
    };
    try {
      await clearOrderCache();
      await forgetNames(["9501"]);
      const pulls = await loadJobList("pull", false, false, loader);
      const returns = await loadJobList("return" as JobKind, false, false, loader);
      assert.equal(pulls.groups[0]?.jobs[0]?.kind, "pull");
      assert.equal(returns.groups[0]?.jobs[0]?.kind, "return");
      assert.equal(calls, 1);
    } finally {
      await clearOrderCache();
      restore("LASSO_API_KEY", previous);
    }
  }));
