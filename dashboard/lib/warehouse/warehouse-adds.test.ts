import assert from "node:assert/strict";
import test from "node:test";
import { lassoRequest } from "./lasso.ts";
import { NOT_SENT_TO_LASSO } from "./pull-sheet.ts";
import {
  OBSERVED_WAREHOUSE_ID,
  orderGroupBody,
  orderLineBody,
  sendWarehouseAdd,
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

test("an approved add reuses Warehouse Adds or posts the unconfirmed group and line", async () => {
  const previousWrites = process.env.LASSO_WRITES_ENABLED;
  const previousAdds = process.env.LASSO_WAREHOUSE_ADDS_ENABLED;
  process.env.LASSO_WRITES_ENABLED = "true";
  process.env.LASSO_WAREHOUSE_ADDS_ENABLED = "true";
  const posts: { path: string; body: Record<string, string | number | boolean> }[] = [];
  try {
    assert.equal(warehouseForAdd(["", "947"]), "947");
    assert.equal(warehouseForAdd([]), OBSERVED_WAREHOUSE_ID);
    assert.deepEqual(orderGroupBody("4401"), { order: 4401, name: "Warehouse Adds" });
    assert.deepEqual(orderLineBody({ orderId: "4401", groupId: "12", productId: "55", warehouseId: "947" }), {
      order: 4401,
      order_group: 12,
      product: 55,
      quantity: 1,
      warehouse: 947,
      discount_percent: 100,
      internal_only: true,
    });

    const created = await sendWarehouseAdd(
      { orderId: "4401", productId: "55", warehouseId: "947" },
      {
        listGroups: async () => [{ id: 3, name: "Audio" }],
        post: async (path, body) => {
          posts.push({ path, body });
          if (path === "/order_groups") return { status: 201, body: { id: 88, name: "Warehouse Adds" } };
          return { status: 201, body: { id: 501 } };
        },
      },
    );
    assert.equal(created.sent, true);
    assert.equal(created.lineId, "501");
    assert.deepEqual(posts.map((item) => item.path), ["/order_groups", "/order_line_items"]);
    assert.equal(posts[1]?.body.internal_only, true);
    assert.equal(posts[1]?.body.discount_percent, 100);
    assert.equal(posts[1]?.body.quantity, 1);

    posts.length = 0;
    const reused = await sendWarehouseAdd(
      { orderId: "sample-parkview", productId: "mic", warehouseId: "" },
      {
        listGroups: async () => [{ id: "adds", name: "Warehouse Adds" }],
        post: async (path, body) => {
          posts.push({ path, body });
          return { status: 200, body: { id: "line-9" } };
        },
      },
    );
    assert.equal(reused.sent, true);
    assert.deepEqual(posts.map((item) => item.path), ["/order_line_items"]);
    assert.equal(posts[0]?.body.order, "sample-parkview");
    assert.equal(posts[0]?.body.order_group, "adds");
    assert.equal(posts[0]?.body.warehouse, 947);

    const refused = await sendWarehouseAdd(
      { orderId: "4401", productId: "55", warehouseId: "947" },
      {
        listGroups: async () => [{ id: 88, name: "Warehouse Adds" }],
        post: async () => ({ status: 400, body: { detail: "no" } }),
      },
    );
    assert.equal(refused.sent, false);
    assert.equal(refused.failed, true);
    assert.match(refused.message, /did not add/);
  } finally {
    restore("LASSO_WRITES_ENABLED", previousWrites);
    restore("LASSO_WAREHOUSE_ADDS_ENABLED", previousAdds);
  }
});
