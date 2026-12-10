import assert from "node:assert/strict";
import test from "node:test";

const DAY = 24 * 60 * 60 * 1000;
const SECRET = "test-secret-test-secret-test-secret-1234";

function salesEnv(): void {
  process.env.SESSION_SECRET = SECRET;
  process.env.DEMO_MODE = "false";
  delete process.env.ALLOWED_EMAILS;
}

test("CRM sign-in lasts 30 days and rolls after a day of use", async () => {
  salesEnv();
  const { FULL_SESSION_MS, extendedFullExpiry } = await import("../session.ts");
  const { createCrmToken, readCrmToken, rollCrmSession } = await import("./token.ts");
  const now = Date.parse("2026-12-10T15:00:00Z");
  const fresh = await createCrmToken({ email: "Jordan.Hale@fdcav.com", name: "Jordan Hale" }, now);

  assert.equal(fresh.exp - now, FULL_SESSION_MS);
  assert.equal(FULL_SESSION_MS, 30 * DAY);
  const read = await readCrmToken(fresh.token, now);
  assert.equal(read?.email, "jordan.hale@fdcav.com");
  assert.equal(read?.name, "Jordan Hale");
  assert.equal(read?.demo, false);
  assert.equal(await rollCrmSession(fresh.token, now + 60_000), null);
  assert.equal(await rollCrmSession(fresh.token, now + DAY - 1000), null);

  const dayLater = now + DAY;
  const due = await rollCrmSession(fresh.token, dayLater);
  assert.ok(due);
  assert.equal(due.exp, dayLater + FULL_SESSION_MS);
  assert.equal(due.exp, extendedFullExpiry({ stage: "full", exp: fresh.exp }, dayLater));
  const renewed = await readCrmToken(due.token, dayLater);
  assert.equal(renewed?.email, "jordan.hale@fdcav.com");
  assert.equal(renewed?.name, "Jordan Hale");
  assert.equal(renewed?.exp, dayLater + FULL_SESSION_MS);

  const weekLeft = await createCrmToken({ email: "jordan.hale@fdcav.com", name: "Jordan Hale" }, now - 23 * DAY);
  assert.equal(weekLeft.exp - now, 7 * DAY);
  assert.equal((await rollCrmSession(weekLeft.token, now))?.exp, now + FULL_SESSION_MS);

  const expired = await createCrmToken({ email: "jordan.hale@fdcav.com", name: "Jordan Hale" }, now - FULL_SESSION_MS - 1000);
  assert.equal(await readCrmToken(expired.token, now), null);
  assert.equal(await rollCrmSession(expired.token, now), null);
  assert.equal(await readCrmToken(`${fresh.token}x`, now), null);
  assert.equal(await rollCrmSession(`${fresh.token}x`, now), null);
});

test("CRM cookies stay httpOnly and match the dashboard secure flag", async () => {
  process.env.VERCEL = "1";
  try {
    const { FULL_SESSION_MS, sessionCookieOptions } = await import("../session.ts");
    const { crmCookieOptions } = await import("./token.ts");
    const now = Date.parse("2026-12-10T15:00:00Z");
    const session = sessionCookieOptions(now + FULL_SESSION_MS, now);
    assert.equal(session.httpOnly, true);
    assert.equal(session.secure, true);
    assert.equal(session.sameSite, "lax");
    assert.equal(session.path, "/");
    assert.equal(session.maxAge, FULL_SESSION_MS / 1000);
    assert.equal(session.expires.getTime(), now + FULL_SESSION_MS);

    const before = Date.now();
    const state = crmCookieOptions(600);
    const after = Date.now();
    assert.equal(state.httpOnly, true);
    assert.equal(state.secure, session.secure);
    assert.equal(state.sameSite, "lax");
    assert.equal(state.path, "/");
    assert.equal(state.maxAge, 600);
    assert.ok(state.expires.getTime() >= before + 600_000);
    assert.ok(state.expires.getTime() <= after + 600_000);

    const cleared = crmCookieOptions(0);
    assert.equal(cleared.httpOnly, true);
    assert.equal(cleared.secure, true);
    assert.equal(cleared.maxAge, 0);
  } finally {
    delete process.env.VERCEL;
  }
});

test("CRM routes renew a Sales sign-in, including /crm/login, without opening other areas", async () => {
  salesEnv();
  process.env.VERCEL = "1";
  try {
    const { NextRequest } = await import("next/server");
    const { middleware } = await import("../../middleware.ts");
    const { FULL_SESSION_MS, createSession, readSession } = await import("../session.ts");
    const { CRM_COOKIE, createCrmToken, readCrmToken } = await import("./token.ts");
    const issued = Date.now() - 2 * DAY;
    const sales = await createCrmToken({ email: "jordan.hale@fdcav.com", name: "Jordan Hale" }, issued);

    async function run(pathname: string, cookie = `${CRM_COOKIE}=${sales.token}`) {
      return middleware(new NextRequest(`https://dash.firstduecom.com${pathname}`, { headers: { cookie } }));
    }

    const login = await run("/crm/login");
    assert.equal(login.status, 200);
    const renewed = login.cookies.get(CRM_COOKIE)?.value;
    assert.ok(renewed);
    assert.notEqual(renewed, sales.token);
    const session = await readCrmToken(renewed);
    assert.equal(session?.email, "jordan.hale@fdcav.com");
    assert.equal(session?.name, "Jordan Hale");
    assert.ok(session);
    assert.ok(Math.abs(session.exp - (Date.now() + FULL_SESSION_MS)) < 5_000);
    const header = login.headers.getSetCookie().find((item) => item.startsWith(`${CRM_COOKIE}=`));
    assert.ok(header);
    assert.match(header, /HttpOnly/i);
    assert.match(header, /Secure/);
    assert.match(header, /SameSite=lax/i);
    assert.match(header, /Path=\//);

    const pipeline = await run("/crm");
    assert.equal(pipeline.status, 200);
    assert.ok(pipeline.cookies.get(CRM_COOKIE)?.value);

    const deals = await run("/api/crm/deals");
    assert.equal(deals.status, 200);
    assert.ok(deals.cookies.get(CRM_COOKIE)?.value);

    const fresh = await createCrmToken({ email: "jordan.hale@fdcav.com", name: "Jordan Hale" });
    const quiet = await run("/crm", `${CRM_COOKIE}=${fresh.token}`);
    assert.equal(quiet.status, 200);
    assert.equal(quiet.cookies.get(CRM_COOKIE), undefined);

    for (const pathname of ["/api/crm/auth/logout", "/api/crm/auth/google", "/api/crm/auth/callback"]) {
      const response = await run(pathname);
      assert.equal(response.status, 200, pathname);
      assert.equal(response.cookies.get(CRM_COOKIE), undefined, pathname);
    }

    const home = await run("/");
    assert.equal(new URL(home.headers.get("location") ?? "", "https://dash.firstduecom.com").pathname, "/login");
    assert.equal(home.cookies.get(CRM_COOKIE), undefined);

    const financials = await run("/financials");
    assert.equal(financials.status, 200);
    assert.equal(financials.cookies.get(CRM_COOKIE), undefined);

    const nix = await createSession({
      email: "nix@firstduecom.com",
      name: "John Nix",
      stage: "full",
      demo: false,
      exp: Date.now() + FULL_SESSION_MS,
    });
    const blocked = await middleware(
      new NextRequest("https://dash.firstduecom.com/crm", { headers: { cookie: `fdc_session=${nix}` } }),
    );
    assert.equal(new URL(blocked.headers.get("location") ?? "", "https://dash.firstduecom.com").pathname, "/warehouse");

    const opsExp = Date.now() + FULL_SESSION_MS - 2 * DAY;
    const ops = await createSession({
      email: "fetcho@fdcav.com",
      name: "Eric",
      stage: "full",
      demo: false,
      exp: opsExp,
    });
    const dashboard = await middleware(
      new NextRequest("https://dash.firstduecom.com/", { headers: { cookie: `fdc_session=${ops}` } }),
    );
    const nextOps = await readSession(dashboard.cookies.get("fdc_session")?.value);
    assert.ok(nextOps);
    assert.ok(nextOps.exp > opsExp);
    assert.equal(dashboard.cookies.get(CRM_COOKIE), undefined);
  } finally {
    delete process.env.VERCEL;
  }
});
