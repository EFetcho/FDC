import assert from "node:assert/strict";
import test from "node:test";
import { NextResponse } from "next/server";
import { DASHBOARD_SESSION_COOKIES, clearDashboardSessions } from "./sign-out.ts";

test("one sign-out clears every dashboard session cookie", () => {
  const response = clearDashboardSessions(NextResponse.redirect("https://dash.firstduecom.com/login"));
  const cleared = new Map(response.cookies.getAll().map((cookie) => [cookie.name, cookie]));
  for (const name of DASHBOARD_SESSION_COOKIES) {
    const cookie = cleared.get(name);
    assert.ok(cookie, name);
    assert.equal(cookie?.value, "");
    assert.equal(cookie?.maxAge, 0);
  }
  assert.equal(cleared.has("fdc_warehouse_kiosk"), false);
  assert.equal(cleared.has("fdc_theme"), false);
});

test("operations and CRM sign-out both drop the other session cookie", async () => {
  const { readFile } = await import("node:fs/promises");
  const ops = await readFile(new URL("../app/api/auth/logout/route.ts", import.meta.url), "utf8");
  const crm = await readFile(new URL("../app/api/crm/auth/logout/route.ts", import.meta.url), "utf8");
  assert.match(ops, /clearDashboardSessions/);
  assert.match(crm, /clearDashboardSessions/);
  assert.equal(ops.includes("accountGrant"), false);
  assert.equal(crm.includes("accountGrant"), false);
});
