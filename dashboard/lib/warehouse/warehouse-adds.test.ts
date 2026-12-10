import assert from "node:assert/strict";
import test from "node:test";
import { lassoRequest } from "./lasso.ts";
import { NOT_SENT_TO_LASSO } from "./pull-sheet.ts";
import {
  createdId,
  linePricingFields,
  lineReadBackMatches,
  OBSERVED_WAREHOUSE_ID,
  orderGroupBody,
  orderLineBody,
  sendWarehouseAdd,
  WAREHOUSE_ADD_PRICING,
  warehouseAddsEnabled,
  warehouseForAdd,
} from "./warehouse-adds.ts";

function restore(name: "LASSO_WRITES_ENABLED" | "LASSO_WAREHOUSE_ADDS_ENABLED", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

test("warehouse adds stay off unless both flags are on, and a POST is refused with writes off", async () => {
  const previousWrites = process.env.LASSO_WRITES_ENABLED;
  const previousAdds = process.env.LASSO_WAREHOUSE_ADDS_ENABLED;
  delete process.env.LASSO_WRITES_ENABLED;
  delete process.env.LASSO_WAREHOUSE_ADDS_ENABLED;
  let called = false;
  const failIfCalled = async () => {
    called = true;
    throw new Error("Lasso was called");
  };
  try {
    assert.equal(warehouseAddsEnabled(), false);
    const pending = await sendWarehouseAdd(
      { orderId: "4401", productId: "55", warehouseId: "947" },
      { listGroups: failIfCalled, post: failIfCalled },
    );
    assert.equal(pending.sent, false);
    assert.equal(pending.failed, false);
    assert.equal(pending.message, NOT_SENT_TO_LASSO);
    assert.equal(called, false);

    process.env.LASSO_WRITES_ENABLED = "true";
    assert.equal(warehouseAddsEnabled(), false);
    process.env.LASSO_WRITES_ENABLED = "false";
    process.env.LASSO_WAREHOUSE_ADDS_ENABLED = "true";
    assert.equal(warehouseAddsEnabled(), false);

    await assert.rejects(
      () =>
        lassoRequest(
          "https://fdcav.api.lasso.io/api/nx/v1/order_groups",
          { method: "POST", body: { order: 4401, name: "Warehouse Adds" } },
          {
            fetchImpl: async () => {
              called = true;
              throw new Error("network");
            },
          },
        ),
      /turned off/,
    );
    assert.equal(called, false);
  } finally {
    restore("LASSO_WRITES_ENABLED", previousWrites);
    restore("LASSO_WAREHOUSE_ADDS_ENABLED", previousAdds);
  }
});

function readBack(overrides: Record<string, unknown> = {}) {
  return {
    id: 501,
    order: 4401,
    order_group: 88,
    product: 55,
    quantity: 1,
    charge_quantity: 1,
    warehouse: 947,
    discount_percent: 100,
    internal_only: true,
    rate: 40,
    ...overrides,
  };
}

test("an approved add posts charge_quantity, parses the array, and trusts the read-back", async () => {
  const previousWrites = process.env.LASSO_WRITES_ENABLED;
  const previousAdds = process.env.LASSO_WAREHOUSE_ADDS_ENABLED;
  process.env.LASSO_WRITES_ENABLED = "true";
  process.env.LASSO_WAREHOUSE_ADDS_ENABLED = "true";
  const posts: { path: string; body: Record<string, string | number | boolean> }[] = [];
  const gets: string[] = [];
  try {
    assert.equal(WAREHOUSE_ADD_PRICING, "discount-100");
    assert.equal(warehouseForAdd(["", "947"]), "947");
    assert.equal(warehouseForAdd([]), OBSERVED_WAREHOUSE_ID);
    assert.deepEqual(orderGroupBody("4401"), { order: 4401, name: "Warehouse Adds" });
    assert.deepEqual(linePricingFields("discount-100"), { discount_percent: 100 });
    assert.deepEqual(linePricingFields("rate-0"), { rate: 0 });
    assert.deepEqual(orderLineBody({ orderId: "4401", groupId: "12", productId: "55", warehouseId: "947" }), {
      order: 4401,
      order_group: 12,
      product: 55,
      quantity: 1,
      charge_quantity: 1,
      warehouse: 947,
      internal_only: true,
      discount_percent: 100,
    });
    assert.equal("rate" in orderLineBody({ orderId: "4401", groupId: "12", productId: "55", warehouseId: "947" }, "rate-0"), true);
    assert.equal("discount_percent" in orderLineBody({ orderId: "4401", groupId: "12", productId: "55", warehouseId: "947" }, "rate-0"), false);
    assert.equal(createdId([{ id: 501, discount_percent: 0 }]), "501");

    const created = await sendWarehouseAdd(
      { orderId: "4401", productId: "55", warehouseId: "947" },
      {
        listGroups: async () => [{ id: 3, name: "Audio" }],
        post: async (path, body) => {
          posts.push({ path, body });
          if (path === "/order_groups") return { status: 201, body: { id: 88, name: "Warehouse Adds", order: 4401 } };
          return { status: 201, body: [{ id: 501, discount_percent: 0, internal_only: false, rate: 40 }] };
        },
        get: async (path) => {
          gets.push(path);
          return { status: 200, body: readBack() };
        },
      },
    );
    assert.equal(created.sent, true);
    assert.equal(created.lineId, "501");
    assert.deepEqual(posts.map((item) => item.path), ["/order_groups", "/order_line_items"]);
    assert.equal(posts[1]?.body.charge_quantity, posts[1]?.body.quantity);
    assert.equal(posts[1]?.body.charge_quantity, 1);
    assert.equal(posts[1]?.body.internal_only, true);
    assert.equal(posts[1]?.body.discount_percent, 100);
    assert.deepEqual(gets, ["/order_line_items/501"]);
    assert.equal(lineReadBackMatches([{ discount_percent: 0, internal_only: false }], {
      lineId: "501",
      orderId: "4401",
      groupId: "88",
      productId: "55",
      warehouseId: "947",
      quantity: 1,
    }), false);

    posts.length = 0;
    gets.length = 0;
    const reused = await sendWarehouseAdd(
      { orderId: "sample-parkview", productId: "mic", warehouseId: "" },
      {
        listGroups: async () => [{ id: "adds", name: "Warehouse Adds" }],
        post: async (path, body) => {
          posts.push({ path, body });
          return { status: 200, body: [{ id: "line-9" }] };
        },
        get: async (path) => {
          gets.push(path);
          return {
            status: 200,
            body: readBack({
              id: "line-9",
              order: "sample-parkview",
              order_group: "adds",
              product: "mic",
            }),
          };
        },
      },
    );
    assert.equal(reused.sent, true);
    assert.deepEqual(posts.map((item) => item.path), ["/order_line_items"]);
    assert.equal(posts[0]?.body.order, "sample-parkview");
    assert.equal(posts[0]?.body.order_group, "adds");
    assert.equal(posts[0]?.body.warehouse, 947);
    assert.equal(posts[0]?.body.charge_quantity, 1);
    assert.deepEqual(gets, ["/order_line_items/line-9"]);

    let reads = 0;
    const refused = await sendWarehouseAdd(
      { orderId: "4401", productId: "55", warehouseId: "947" },
      {
        listGroups: async () => [{ id: 88, name: "Warehouse Adds" }],
        post: async () => ({ status: 400, body: { charge_quantity: ["This field is required."] } }),
        get: async () => {
          reads += 1;
          return { status: 200, body: readBack() };
        },
      },
    );
    assert.equal(refused.sent, false);
    assert.equal(refused.failed, true);
    assert.equal(reads, 0);
    assert.match(refused.message, /did not add/);

    const unconfirmed = await sendWarehouseAdd(
      { orderId: "4401", productId: "55", warehouseId: "947" },
      {
        listGroups: async () => [{ id: 88, name: "Warehouse Adds" }],
        post: async () => ({ status: 201, body: [{ id: 501, discount_percent: 100, internal_only: true }] }),
        get: async () => ({ status: 200, body: readBack({ discount_percent: 0 }) }),
      },
    );
    assert.equal(unconfirmed.sent, false);
    assert.equal(unconfirmed.failed, true);
    assert.equal(unconfirmed.lineId, "501");
    assert.match(unconfirmed.message, /read-back did not confirm/);
  } finally {
    restore("LASSO_WRITES_ENABLED", previousWrites);
    restore("LASSO_WAREHOUSE_ADDS_ENABLED", previousAdds);
  }
});
