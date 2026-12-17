import assert from "node:assert/strict";
import test from "node:test";
import { buildSeed } from "../crm/seed.ts";
import { saveTeam } from "../crm/mutate.ts";
import { canOpenWarehouse, isWarehouseOnly, landingPath } from "./access.ts";
import { crmNavLinks } from "../finance/nav.ts";
import { lassoAuthorization, lassoRequest, lassoWritesEnabled, lassoWritesEnabledFor, patchBody, safeLassoUrl } from "./lasso.ts";
import { PERMISSION_GRANTS, WAREHOUSE_LASSO_WRITE, hasPermission, CRM_PL_VIEW } from "../permissions.ts";
import { attachEvents, readClientName, readEventInfo } from "./events.ts";
import { applyStartToggle } from "./starts.ts";
import { groupJobs, includeStatus, jobCards, listStatusLabel, normalizeOrder, ORDER_STATUS } from "./orders.ts";
import { parseDwResult, powerIntent } from "./rf-power.ts";
import { zonedDateTime } from "../time.ts";
import {
  assessAsset,
  describeProduct,
  findStencilField,
  isEpc,
  planManufacturerSerial,
  resolveStencil,
  mismatchedFields,
  convertedMessage,
  saveMismatchMessage,
  undoPayload,
  type AssetView,
} from "./rfid.ts";
import { sampleLookup } from "./sample.ts";

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

test("warehouse crew stay on warehouse and owners still reach everything", () => {
  const crew = { email: "alex.ruiz@fdcav.com", role: "WAREHOUSE" as const };
  const eric = { email: "fetcho@firstduecom.com", role: "WAREHOUSE" as const };
  const sales = { email: "jordan.hale@fdcav.com", role: "SALES" as const };
  assert.equal(isWarehouseOnly(crew), true);
  assert.equal(canOpenWarehouse(crew), true);
  assert.equal(landingPath(crew, "/crm"), "/warehouse");
  assert.equal(isWarehouseOnly(eric), false);
  assert.equal(canOpenWarehouse(eric), true);
  assert.equal(landingPath(eric, "/warehouse"), "/warehouse");
  assert.equal(landingPath(eric, "/tasks"), "/tasks");
  assert.equal(landingPath(eric, null), "/crm");
  assert.equal(landingPath(crew, "/tasks"), "/warehouse");
  assert.equal(canOpenWarehouse(sales), false);
  assert.equal(landingPath(sales, "/warehouse"), "/crm");
  const salesNav = crmNavLinks({ role: "SALES", showFinance: false });
  const adminNav = crmNavLinks({ role: "ADMIN", showFinance: false });
  assert.equal(salesNav.some((link) => link.id === "warehouse"), false);
  assert.equal(adminNav.some((link) => link.href === "/warehouse"), true);
});

test("settings can save the warehouse role", () => {
  const db = buildSeed("2026-12-07");
  db.team.push({ email: "alex.ruiz@fdcav.com", name: "Alex Ruiz", role: "SALES", slackUserId: "" });
  saveTeam(
    db,
    db.team.map((member) => (member.email === "alex.ruiz@fdcav.com" ? { ...member, role: "WAREHOUSE" } : member)),
    { email: "fetcho@fdcav.com", name: "Eric Fetcho" },
  );
  assert.equal(db.team.find((member) => member.email === "alex.ruiz@fdcav.com")?.role, "WAREHOUSE");
});

test("Mfr Serial Number prepends the old barcode, including null and an existing value", () => {
  assert.deepEqual(planManufacturerSerial("1650", null), { manufacturerSerialNumber: "1650", adjusted: "empty" });
  assert.deepEqual(planManufacturerSerial("1650", ""), { manufacturerSerialNumber: "1650", adjusted: "empty" });
  assert.deepEqual(planManufacturerSerial("  1650  ", "   "), { manufacturerSerialNumber: "1650", adjusted: "empty" });
  assert.deepEqual(planManufacturerSerial("FD-EPSON-2002", "Epson Mini PJs"), {
    manufacturerSerialNumber: "FD-EPSON-2002 Epson Mini PJs",
    adjusted: "prepended",
  });
  assert.deepEqual(planManufacturerSerial("FD-TAG-F1", "  AirTags F1  "), {
    manufacturerSerialNumber: "FD-TAG-F1 AirTags F1",
    adjusted: "prepended",
  });
  assert.deepEqual(planManufacturerSerial("1650", "1650"), { manufacturerSerialNumber: "1650", adjusted: "kept" });
  assert.deepEqual(planManufacturerSerial("1650", "1650 already here"), {
    manufacturerSerialNumber: "1650 already here",
    adjusted: "kept",
  });
  assert.deepEqual(planManufacturerSerial("1650", "1650Epson"), {
    manufacturerSerialNumber: "1650 1650Epson",
    adjusted: "prepended",
  });
  assert.equal(findStencilField({ product_name: "QSC" }), null);
  assert.deepEqual(findStencilField({ custom: { stencil: "Epson Mini PJs" } }), { key: "stencil", value: "Epson Mini PJs" });
  assert.equal(resolveStencil([{ product_name: "QSC" }], undefined).source, "unknown");
  assert.equal(resolveStencil([{ product_name: "QSC" }], "AirTags F1").source, "seed");
  assert.equal(resolveStencil([{ stencil: "" }], "AirTags F1").source, "api");
  assert.equal(resolveStencil([{ stencil: "" }], "AirTags F1").value, "");
});

test("blocked assets and duplicate barcodes stop before a tag scan", () => {
  const base: AssetView = {
    id: "1",
    productName: "QSC",
    productDetail: "",
    productId: "",
    unresolved: false,
    serial: "FD-QSC-1001",
    status: "Available",
    onOrderId: null,
  };
  assert.equal(assessAsset(base, null, base.serial).ok, true);
  assert.equal(assessAsset({ ...base, status: "Out" }, null, base.serial).ok, false);
  assert.equal(assessAsset({ ...base, status: "Filled" }, null, base.serial).ok, false);
  assert.equal(assessAsset({ ...base, status: "Returning" }, null, base.serial).ok, false);
  assert.match(String(assessAsset({ ...base, onOrderId: "99" }, null, base.serial).ok === false && "order"), /order/);
  const converted = assessAsset({ ...base, serial: "E280116060000209A1B2C3D4" }, null, "E280116060000209A1B2C3D4");
  assert.equal(converted.ok, false);
  if (!converted.ok) assert.match(converted.message, /already converted/);
  assert.equal(isEpc("E280116060000209A1B2C3D4"), true);
  assert.equal(isEpc("FD-QSC-1001"), false);
  const missing = sampleLookup("NOPE");
  assert.equal(missing.ok, false);
  const dup = sampleLookup("FD-DUP");
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.tone, "duplicate");
  const nick = sampleLookup("FD-TAG-F1");
  assert.equal(nick.ok, true);
  if (nick.ok) {
    assert.equal(nick.manufacturerSerial, "AirTags F1");
    assert.equal(nick.plan.manufacturerSerialNumber, "FD-TAG-F1 AirTags F1");
    assert.equal(nick.plan.adjusted, "prepended");
  }
  const bare = sampleLookup("FD-QSC-1001");
  assert.equal(bare.ok, true);
  if (bare.ok) {
    assert.equal(bare.manufacturerSerial, null);
    assert.equal(bare.plan.manufacturerSerialNumber, "FD-QSC-1001");
  }
});

test("live RFID writes need the flag, and only owners, John Nix, and Nate Ochoa", () => {
  const previous = process.env.LASSO_WRITES_ENABLED;
  const eric = { email: "fetcho@firstduecom.com", role: "ADMIN" as const };
  const nix = { email: "nix@firstduecom.com", role: "WAREHOUSE" as const };
  const ochoa = { email: "ochoa@firstduecom.com", role: "WAREHOUSE" as const };
  assert.deepEqual(PERMISSION_GRANTS[WAREHOUSE_LASSO_WRITE], {
    owners: true,
    roles: [],
    emails: ["nix@firstduecom.com", "ochoa@firstduecom.com"],
  });
  assert.equal(PERMISSION_GRANTS[WAREHOUSE_LASSO_WRITE].roles.includes("WAREHOUSE"), false);
  assert.equal(hasPermission({ email: nix.email, role: "SALES" }, CRM_PL_VIEW), false);
  assert.equal(hasPermission({ email: ochoa.email, role: "SALES" }, CRM_PL_VIEW), false);

  process.env.LASSO_WRITES_ENABLED = "true";
  assert.equal(lassoWritesEnabledFor(eric), true);
  assert.equal(lassoWritesEnabledFor({ email: "Nix@FirstDueCom.com", role: "WAREHOUSE" }), true);
  assert.equal(lassoWritesEnabledFor({ email: "Ochoa@FirstDueCom.com", role: "WAREHOUSE" }), true);
  assert.equal(lassoWritesEnabledFor(ochoa), true);
  assert.equal(lassoWritesEnabledFor({ email: "ochoa@fdcav.com", role: "WAREHOUSE" }), false);
  assert.equal(lassoWritesEnabledFor({ email: "alex.ruiz@fdcav.com", role: "WAREHOUSE" }), false);

  delete process.env.LASSO_WRITES_ENABLED;
  assert.equal(lassoWritesEnabledFor(eric), false);
  assert.equal(lassoWritesEnabledFor(nix), false);
  assert.equal(lassoWritesEnabledFor(ochoa), false);
  process.env.LASSO_WRITES_ENABLED = "false";
  assert.equal(lassoWritesEnabledFor(eric), false);
  assert.equal(lassoWritesEnabledFor(ochoa), false);
  restore("LASSO_WRITES_ENABLED", previous);
});

test("one patch sets Mfr Serial Number and the RFID tag, and writes stay off", async () => {
  const previousWrites = process.env.LASSO_WRITES_ENABLED;
  const previousKey = process.env.LASSO_API_KEY;
  delete process.env.LASSO_WRITES_ENABLED;
  process.env.LASSO_API_KEY = "test-key";
  assert.equal(lassoWritesEnabled(), false);
  const body = patchBody("FD-EPSON-2002 Epson Mini PJs", "E280116060000209A1B2C3D5");
  assert.deepEqual(body, {
    manufacturer_serial_number: "FD-EPSON-2002 Epson Mini PJs",
    asset_serial_code: "E280116060000209A1B2C3D5",
  });
  assert.equal("stencil" in body, false);
  assert.throws(() => patchBody("x", ""), /serial/);
  const cleared = undoPayload("42", { assetSerialCode: "1650", manufacturerSerialNumber: null });
  assert.deepEqual(cleared.body, { asset_serial_code: "1650", manufacturer_serial_number: null });
  const restored = undoPayload("42", { assetSerialCode: "1650", manufacturerSerialNumber: "1650 Epson Mini PJs" });
  assert.deepEqual(restored.body, {
    asset_serial_code: "1650",
    manufacturer_serial_number: "1650 Epson Mini PJs",
  });
  const expected = { assetSerialCode: "E280116060000209A1B2C3D5", manufacturerSerialNumber: "1650" };
  assert.deepEqual(mismatchedFields(expected, { assetSerialCode: "E280116060000209A1B2C3D5", manufacturerSerialNumber: "1650" }), []);
  assert.deepEqual(
    mismatchedFields(expected, { assetSerialCode: "E280116060000209A1B2C3D5", manufacturerSerialNumber: null }),
    ["Mfr Serial Number"],
  );
  assert.deepEqual(
    mismatchedFields(expected, { assetSerialCode: "OLD", manufacturerSerialNumber: "1650" }),
    ["asset serial code"],
  );
  assert.deepEqual(mismatchedFields(expected, { assetSerialCode: "OLD", manufacturerSerialNumber: null }), [
    "asset serial code",
    "Mfr Serial Number",
  ]);
  assert.equal(convertedMessage("1650"), "Converted. RFID tag saved. Old barcode 1650 saved to Mfr Serial Number.");
  assert.match(saveMismatchMessage(["Mfr Serial Number"]), /Mfr Serial Number/);
  assert.match(saveMismatchMessage(["asset serial code"]), /asset serial code/);
  let called = false;
  await assert.rejects(
    () =>
      lassoRequest(
        "https://fdcav.api.lasso.io/api/nx/v1/serialized_items/42",
        { method: "PATCH", body },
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
  assert.equal(safeLassoUrl("https://evil.example/api/nx/v1/orders"), null);
  assert.match(safeLassoUrl("https://fdcav.api.lasso.io/api/nx/v1/orders?page=2") ?? "", /orders/);
  restore("LASSO_WRITES_ENABLED", previousWrites);
  restore("LASSO_API_KEY", previousKey);
});

test("orders keep confirmed work and drop completed and cancelled", () => {
  const today = "2026-12-07";
  const at = (key: string, hour: number) => zonedDateTime(key, hour, 0).toISOString();
  const orders = [
    normalizeOrder({
      id: 11,
      name: "Parkview Summit",
      client: { name: "Parkview Health" },
      status_id: ORDER_STATUS.confirmed,
      prep_start: at(today, 8),
      leaves: at(today, 11),
      return: at("2026-12-08", 16),
    }),
    normalizeOrder({
      id: "done",
      name: "Finished",
      client_name: "Done Co",
      status_id: ORDER_STATUS.completed,
      prep_start: at(today, 9),
      return: at(today, 18),
    }),
    normalizeOrder({
      id: "nope",
      name: "Cancelled",
      status: "Cancelled",
      client_name: "City",
      prep_start: at("2026-12-09", 9),
    }),
    normalizeOrder({
      id: "quote",
      name: "Botanical",
      status_id: ORDER_STATUS.quoting,
      client_name: "Gardens",
      prep_start: at(today, 14),
    }),
  ].filter((order) => order !== null);
  assert.equal(includeStatus(ORDER_STATUS.cancelled, true), false);
  const pulls = jobCards(orders, "pull", false, today);
  assert.deepEqual(pulls.map((job) => job.name), ["Parkview Summit"]);
  assert.equal(pulls[0]?.bucket, "today");
  assert.match(pulls[0]?.whenLabel ?? "", /Prep/);
  const withQuotes = jobCards(orders, "pull", true, today);
  const botanical = withQuotes.find((job) => job.name === "Botanical");
  assert.equal(botanical?.statusId, ORDER_STATUS.quoting);
  assert.equal(botanical?.statusLabel, "Quoting");
  assert.equal(listStatusLabel(ORDER_STATUS.quoting), "Unconfirmed");
  assert.equal(listStatusLabel(ORDER_STATUS.confirmed), "Confirmed");
  assert.equal(withQuotes.some((job) => job.statusId === ORDER_STATUS.completed || job.statusId === ORDER_STATUS.cancelled), false);
  const returns = groupJobs(jobCards(orders, "return", false, today));
  assert.equal(returns[0]?.id, "tomorrow");
  assert.equal(returns[0]?.jobs[0]?.name, "Parkview Summit");
});

test("a 429 backs off and then reads the list", async () => {
  const previousKey = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "test-key";
  let calls = 0;
  const page = await lassoRequest(
    "https://fdcav.api.lasso.io/api/nx/v1/orders?page_size=100",
    { method: "GET" },
    {
      sleep: async () => {},
      fetchImpl: async (_url, init) => {
        calls += 1;
        assert.equal(init?.method, "GET");
        const headers = init?.headers as Record<string, string>;
        assert.equal(headers["LASSO-APIKEY"], "test-key");
        assert.equal(headers.Authorization, undefined);
        if (calls === 1) return new Response("{}", { status: 429, headers: { "retry-after": "1" } });
        return new Response(JSON.stringify({ results: [{ id: 1 }] }), { status: 200 });
      },
    },
  );
  assert.equal(calls, 2);
  assert.equal(page.status, 200);
  restore("LASSO_API_KEY", previousKey);
});

test("schedule_dates place LVIP on returns this week and Braun on pulls this week", () => {
  const today = "2026-12-07";
  const lvip = normalizeOrder({
    id: 159330,
    name: "Main",
    status: 2407,
    event: 501,
    schedule_dates: {
      prep_start: "2026-12-07T01:00:00.000Z",
      prep_end: null,
      leaves: "2026-12-07T05:00:00.000Z",
      return: "2026-12-11T04:59:00.000Z",
      load_in: null,
      load_out: null,
      pick_up: null,
    },
  });
  const braun = normalizeOrder({
    id: 186945,
    name: "Braun 16x9 Will Call",
    status: 2407,
    event: 502,
    schedule_dates: {
      prep_start: "2026-12-09T11:00:00.000Z",
      prep_end: "2026-12-09T13:00:00.000Z",
      leaves: "2026-12-09T23:00:00.000Z",
      return: "2026-12-15T04:59:00.000Z",
    },
  });
  assert.ok(lvip && braun);
  assert.equal(lvip.eventId, "501");
  assert.equal(lvip.prepStart, "2026-12-07T01:00:00.000Z");
  const orders = [lvip, braun];
  const pulls = jobCards(orders, "pull", false, today);
  const returns = jobCards(orders, "return", false, today);
  const braunPull = pulls.find((job) => job.name === "Braun 16x9 Will Call");
  const lvipReturn = returns.find((job) => job.name === "Main");
  assert.equal(pulls.some((job) => job.name === "Main"), false);
  assert.equal(braunPull?.bucket, "week");
  assert.match(braunPull?.whenLabel.replace(/\s+/g, " ") ?? "", /Wednesday/);
  assert.match(braunPull?.whenLabel.replace(/\s+/g, " ") ?? "", /6:00 AM/);
  assert.equal(lvipReturn?.bucket, "week");
  assert.match(lvipReturn?.whenLabel.replace(/\s+/g, " ") ?? "", /Thursday/);
  assert.match(lvipReturn?.whenLabel.replace(/\s+/g, " ") ?? "", /11:59 PM/);
  assert.equal(returns.find((job) => job.name === "Braun 16x9 Will Call")?.bucket, "later");
});

test("later keeps the next 5 pulls after this week, with no 21-day cap", () => {
  const today = "2026-12-07";
  const far = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2027-01-20"];
  const orders = far.map((day) => {
    const order = normalizeOrder({
      id: day,
      name: day,
      status: 2407,
      prep_start: `${day}T15:00:00.000Z`,
    });
    assert.ok(order);
    return order;
  });
  const thisWeek = normalizeOrder({
    id: 9,
    name: "Wednesday pull",
    status: 2407,
    prep_start: "2026-12-09T15:00:00.000Z",
  });
  assert.ok(thisWeek);
  const pulls = jobCards([thisWeek, ...orders], "pull", false, today);
  assert.equal(pulls.find((job) => job.name === "Wednesday pull")?.bucket, "week");
  const later = pulls.filter((job) => job.bucket === "later").map((job) => job.name);
  assert.deepEqual(later, ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
});

test("start pull toggles on and off and keeps who turned it on", () => {
  const on = applyStartToggle({}, { orderId: "159330", kind: "pull", email: "nate@fdcav.com", name: "Nate Ochoa", at: "2026-12-08T00:00:00.000Z" });
  assert.equal(on.start?.name, "Nate Ochoa");
  assert.equal(on.start?.at, "2026-12-08T00:00:00.000Z");
  const off = applyStartToggle(on.map, { orderId: "159330", kind: "pull", email: "john@fdcav.com", name: "John Nix" });
  assert.equal(off.start, null);
  assert.equal(off.map["159330:pull"], undefined);
});

test("event title becomes the card name and the order name is the subtitle", async () => {
  const order = normalizeOrder({ id: 159330, name: "Main", status: 2407, event: 501, schedule_dates: { return: "2026-12-11T04:59:00.000Z" } });
  assert.ok(order);
  const [filled] = await attachEvents([order], async (url) => {
    if (url.endsWith("/events/501")) return { status: 200, body: { name: "Dec 2026 LFG LVIP", client: 88 } };
    if (url.endsWith("/clients/88")) return { status: 200, body: { name: "LFG" } };
    return { status: 404, body: null };
  });
  assert.equal(filled?.eventName, "Dec 2026 LFG LVIP");
  assert.equal(filled?.client, "LFG");
  const card = jobCards([filled!], "return", false, "2026-12-07")[0];
  assert.equal(card?.name, "Dec 2026 LFG LVIP");
  assert.equal(card?.subtitle, "Main");
  assert.equal(readEventInfo({ name: "Dec 2026 LFG LVIP", client: { id: 88, name: "LFG" } })?.clientName, "LFG");
  assert.equal(readClientName({ name: "LFG" }), "LFG");
});

test("RF power intent updates only the RFID transmit power", () => {
  const intent = powerIntent("high", "FDC Warehouse");
  assert.equal(intent.action, "com.symbol.datawedge.api.ACTION");
  assert.equal(intent.data["com.symbol.datawedge.api.SET_CONFIG"].CONFIG_MODE, "UPDATE");
  assert.equal(intent.data["com.symbol.datawedge.api.SET_CONFIG"].PROFILE_NAME, "FDC Warehouse");
  const plugin = intent.data["com.symbol.datawedge.api.SET_CONFIG"].PLUGIN_CONFIG[0];
  assert.equal(plugin.PLUGIN_NAME, "RFID");
  assert.equal(plugin.RESET_CONFIG, "false");
  assert.equal(plugin.PARAM_LIST.rfid_antenna_transmit_power, "24");
  assert.equal(intent.data.SEND_RESULT, "LAST_RESULT");
  assert.deepEqual(parseDwResult({ data: { RESULT: "SUCCESS", COMMAND_IDENTIFIER: "fdc-rf-power-high" } }), {
    ok: true,
    command: "fdc-rf-power-high",
  });
  assert.equal(parseDwResult({ data: { RESULT: "FAILURE", COMMAND_IDENTIFIER: "fdc-rf-power-low" } })?.ok, false);
  assert.equal(parseDwResult({ RESULT: "SUCCESS", COMMAND_IDENTIFIER: "other" }), null);
});

test("a product id resolves to a name, and a miss stays Unknown item", () => {
  const named = describeProduct(
    { id: 9, product: 42, asset_serial_code: "FD-EPSON-2002" },
    { id: 42, name: "Epson Mini PJ", category: "Projectors", model: "L690U" },
  );
  assert.equal(named.name, "Epson Mini PJ");
  assert.equal(named.detail, "Projectors · L690U");
  assert.equal(named.productId, "42");
  assert.equal(named.unresolved, false);
  const missing = describeProduct({ id: 9, product: 42 }, null);
  assert.equal(missing.name, "Unknown item");
  assert.equal(missing.detail, "Product 42");
  assert.equal(missing.unresolved, true);
  const embedded = describeProduct({ product_name: "QSC K12.2", product: 7 }, null);
  assert.equal(embedded.name, "QSC K12.2");
  assert.equal(embedded.unresolved, false);
});

test("the Lasso key is sent as LASSO-APIKEY with any bearer prefix removed", () => {
  const previousKey = process.env.LASSO_API_KEY;
  process.env.LASSO_API_KEY = "plain-key";
  assert.equal(lassoAuthorization(), "plain-key");
  process.env.LASSO_API_KEY = "Bearer secret-key";
  assert.equal(lassoAuthorization(), "secret-key");
  process.env.LASSO_API_KEY = "token other-key";
  assert.equal(lassoAuthorization(), "other-key");
  restore("LASSO_API_KEY", previousKey);
});
