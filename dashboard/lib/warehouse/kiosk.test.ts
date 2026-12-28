import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET as activateKiosk } from "../../app/api/warehouse/kiosk/route.ts";
import { middleware } from "../../middleware.ts";
import { warehouseMenu } from "./access.ts";
import {
  KIOSK_COOKIE,
  KIOSK_SESSION_MS,
  clientIp,
  createKioskCookie,
  kioskActivationAllowed,
  kioskEnabled,
  kioskMiddlewareDecision,
  readKioskCookie,
} from "./kiosk.ts";

const TOKEN = "warehouse-kiosk-test-token-value";
const SHOP_IP = "50.102.210.56";
const OTHER_IP = "203.0.113.10";

function withKioskEnv(run: () => Promise<void> | void, env?: { token?: string | null; ips?: string | null }) {
  const previousToken = process.env.WAREHOUSE_KIOSK_TOKEN;
  const previousIps = process.env.WAREHOUSE_KIOSK_ALLOWED_IPS;
  const previousVercel = process.env.VERCEL;
  if (env?.token === null) delete process.env.WAREHOUSE_KIOSK_TOKEN;
  else process.env.WAREHOUSE_KIOSK_TOKEN = env?.token ?? TOKEN;
  if (env?.ips === null) delete process.env.WAREHOUSE_KIOSK_ALLOWED_IPS;
  else process.env.WAREHOUSE_KIOSK_ALLOWED_IPS = env?.ips ?? SHOP_IP;
  process.env.VERCEL = "1";
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (previousToken === undefined) delete process.env.WAREHOUSE_KIOSK_TOKEN;
      else process.env.WAREHOUSE_KIOSK_TOKEN = previousToken;
      if (previousIps === undefined) delete process.env.WAREHOUSE_KIOSK_ALLOWED_IPS;
      else process.env.WAREHOUSE_KIOSK_ALLOWED_IPS = previousIps;
      if (previousVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = previousVercel;
    });
}

function activationRequest(token: string | null, ip: string | null) {
  const url = new URL("https://dash.firstduecom.com/api/warehouse/kiosk");
  if (token !== null) url.searchParams.set("token", token);
  const headers = new Headers();
  if (ip) {
    headers.set("x-real-ip", ip);
    headers.set("x-forwarded-for", `${ip}, 10.0.0.1`);
  }
  return new Request(url, { headers });
}

function pageRequest(path: string, cookie?: string, ip = SHOP_IP) {
  const headers = new Headers();
  headers.set("x-real-ip", ip);
  headers.set("x-forwarded-for", ip);
  if (cookie) headers.set("cookie", `${KIOSK_COOKIE}=${cookie}`);
  return new NextRequest(`https://dash.firstduecom.com${path}`, { headers });
}

function cookieFrom(response: Response): string | undefined {
  const header = response.headers.get("set-cookie") ?? "";
  const match = header.match(new RegExp(`${KIOSK_COOKIE}=([^;]+)`));
  return match?.[1];
}

test("kiosk login stays off when either env var is unset or empty", async () => {
  await withKioskEnv(async () => {
    assert.equal(kioskEnabled(), false);
    assert.equal(await kioskActivationAllowed(TOKEN, SHOP_IP), false);
    const missingToken = await activateKiosk(activationRequest(TOKEN, SHOP_IP));
    assert.equal(missingToken.status, 403);
    assert.equal(cookieFrom(missingToken), undefined);
  }, { token: null });

  await withKioskEnv(async () => {
    assert.equal(kioskEnabled(), false);
    const missingIps = await activateKiosk(activationRequest(TOKEN, SHOP_IP));
    assert.equal(missingIps.status, 403);
  }, { ips: null });

  await withKioskEnv(async () => {
    assert.equal(kioskEnabled(), false);
    const empty = await activateKiosk(activationRequest(TOKEN, SHOP_IP));
    assert.equal(empty.status, 403);
  }, { token: "   ", ips: "  " });
});

test("a valid token and allowed IP set a 30-day cookie and redirect to /warehouse", async () => {
  await withKioskEnv(async () => {
    const before = Date.now();
    const response = await activateKiosk(activationRequest(TOKEN, SHOP_IP));
    assert.equal(response.status, 302);
    assert.equal(new URL(response.headers.get("location") ?? "", "https://dash.firstduecom.com").pathname, "/warehouse");
    const setCookie = response.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);
    const value = cookieFrom(response);
    assert.ok(value);
    const session = await readKioskCookie(value);
    assert.ok(session);
    assert.equal(session?.kind, "warehouse-kiosk");
    assert.equal((session?.exp ?? 0) - (session?.iat ?? 0), KIOSK_SESSION_MS);
    assert.ok((session?.exp ?? 0) >= before + KIOSK_SESSION_MS - 5_000);
    const maxAge = setCookie.match(/Max-Age=(\d+)/i);
    assert.equal(Number(maxAge?.[1]), KIOSK_SESSION_MS / 1000);
  });
});

test("a bad token is rejected and does not set a cookie", async () => {
  await withKioskEnv(async () => {
    const response = await activateKiosk(activationRequest("wrong-token", SHOP_IP));
    assert.equal(response.status, 403);
    assert.equal(cookieFrom(response), undefined);
    const missing = await activateKiosk(activationRequest(null, SHOP_IP));
    assert.equal(missing.status, 403);
  });
});

test("a disallowed IP is rejected on activation and on later kiosk requests", async () => {
  await withKioskEnv(async () => {
    const activation = await activateKiosk(activationRequest(TOKEN, OTHER_IP));
    assert.equal(activation.status, 403);
    assert.equal(cookieFrom(activation), undefined);

    const cookie = (await createKioskCookie()).value;
    const warehouse = await middleware(pageRequest("/warehouse", cookie, OTHER_IP));
    assert.equal(warehouse.status, 302);
    assert.equal(new URL(warehouse.headers.get("location") ?? "", "https://dash.firstduecom.com").pathname, "/warehouse/login");

    const api = await middleware(pageRequest("/api/warehouse/refresh", cookie, OTHER_IP));
    assert.equal(api.status, 403);
  });
});

test("a kiosk session can open warehouse pages and APIs and is blocked elsewhere", async () => {
  await withKioskEnv(async () => {
    const cookie = (await createKioskCookie()).value;
    for (const path of ["/warehouse", "/warehouse/assets", "/warehouse/159330", "/api/warehouse/refresh", "/api/warehouse/assets"]) {
      const response = await middleware(pageRequest(path, cookie));
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("location"), null, path);
    }

    for (const path of ["/", "/websites", "/website-stats", "/calendar", "/tasks", "/crm", "/pnl", "/financials", "/login"]) {
      const response = await middleware(pageRequest(path, cookie));
      assert.equal(response.status, 302, path);
      assert.equal(new URL(response.headers.get("location") ?? "", "https://dash.firstduecom.com").pathname, "/warehouse", path);
    }

    for (const path of [
      "/api/dashboard",
      "/api/action",
      "/api/tasks",
      "/api/crm/deals",
      "/api/finance/ingest",
      "/api/widget/today",
      "/api/website-traffic",
      "/api/website-traffic/snapshot",
    ]) {
      const response = await middleware(pageRequest(path, cookie));
      assert.equal(response.status, 403, path);
    }
  });
});

test("rotating WAREHOUSE_KIOSK_TOKEN invalidates existing kiosk cookies", async () => {
  await withKioskEnv(async () => {
    const cookie = (await createKioskCookie()).value;
    assert.ok(await readKioskCookie(cookie));
    process.env.WAREHOUSE_KIOSK_TOKEN = "rotated-warehouse-kiosk-token";
    assert.equal(await readKioskCookie(cookie), null);
    const blocked = await middleware(pageRequest("/api/dashboard", cookie));
    assert.equal(blocked.status, 401);
    const page = await middleware(pageRequest("/", cookie));
    assert.equal(page.status, 307);
    assert.equal(new URL(page.headers.get("location") ?? "", "https://dash.firstduecom.com").pathname, "/login");
  });
});

test("kiosk IP extraction prefers Vercel headers and the warehouse menu stays kiosk-only", () => {
  const headers = new Headers({
    "x-real-ip": SHOP_IP,
    "x-forwarded-for": `${OTHER_IP}, 10.0.0.1`,
  });
  assert.equal(clientIp({ headers }), SHOP_IP);
  assert.equal(clientIp({ headers: new Headers({ "x-forwarded-for": `${SHOP_IP}, 10.0.0.1` }) }), SHOP_IP);
  assert.equal(
    clientIp({
      headers: new Headers({
        "x-vercel-forwarded-for": SHOP_IP,
        "x-real-ip": OTHER_IP,
        "x-forwarded-for": OTHER_IP,
      }),
    }),
    SHOP_IP,
  );
  assert.deepEqual(kioskMiddlewareDecision("/crm", true), { type: "redirect", path: "/warehouse" });
  assert.deepEqual(kioskMiddlewareDecision("/cables", true), { type: "redirect", path: "/warehouse" });
  assert.deepEqual(kioskMiddlewareDecision("/api/cables/shows", true), {
    type: "json",
    status: 403,
    error: "This kiosk can only open the warehouse.",
  });
  assert.deepEqual(kioskMiddlewareDecision("/api/dashboard", true), {
    type: "json",
    status: 403,
    error: "This kiosk can only open the warehouse.",
  });
  const menu = warehouseMenu({ email: "warehouse-kiosk@local", role: "WAREHOUSE", demo: false, source: "kiosk" });
  assert.equal(menu.kiosk, true);
  assert.equal(menu.showOps, false);
  assert.equal(menu.showFinance, false);
  assert.equal(menu.showTasks, false);
});
