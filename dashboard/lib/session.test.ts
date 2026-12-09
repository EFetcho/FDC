import assert from "node:assert/strict";
import test from "node:test";

test("session cookie round trip", async () => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
  process.env.DEMO_MODE = "false";
  delete process.env.ALLOWED_EMAILS;
  const { createSession, readSession } = await import("./session.ts");
  const token = await createSession({
    email: "fetcho@fdcav.com",
    name: "Eric",
    stage: "full",
    demo: false,
    exp: Date.now() + 60_000,
  });
  const session = await readSession(token);
  assert.equal(session?.email, "fetcho@fdcav.com");
  assert.equal(session?.stage, "full");
  assert.equal(await readSession(`${token}x`), null);
});

test("full sessions last 30 days and roll after a day of use", async () => {
  const { FULL_SESSION_MS, extendedFullExpiry, stageExpiry } = await import("./session.ts");
  const now = Date.parse("2026-12-07T15:00:00Z");
  const fresh = stageExpiry("full", now);
  assert.equal(fresh - now, FULL_SESSION_MS);
  assert.equal(FULL_SESSION_MS, 30 * 24 * 60 * 60 * 1000);
  assert.equal(extendedFullExpiry({ stage: "full", exp: fresh }, now + 60_000), null);
  assert.equal(stageExpiry("pending", now) - now, 15 * 60 * 1000);
  assert.equal(stageExpiry("verify", now) - now, 15 * 60 * 1000);

  const dayLater = now + 24 * 60 * 60 * 1000 + 1000;
  const rolled = extendedFullExpiry({ stage: "full", exp: fresh }, dayLater);
  assert.equal(rolled, dayLater + FULL_SESSION_MS);

  const legacy = now + 18 * 60 * 60 * 1000;
  assert.equal(extendedFullExpiry({ stage: "full", exp: legacy }, now), now + FULL_SESSION_MS);
  assert.equal(extendedFullExpiry({ stage: "verify", exp: fresh }, dayLater), null);
});

test("full session cookie stays for 30 days, httpOnly, and secure on Vercel", async () => {
  process.env.VERCEL = "1";
  try {
    const { FULL_SESSION_MS, sessionCookieOptions, stageExpiry } = await import("./session.ts");
    const now = Date.parse("2026-12-09T15:00:00Z");
    const options = sessionCookieOptions(stageExpiry("full", now), now);
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, "lax");
    assert.equal(options.path, "/");
    assert.equal(options.maxAge, FULL_SESSION_MS / 1000);
    assert.equal(options.expires.getTime(), now + FULL_SESSION_MS);
  } finally {
    delete process.env.VERCEL;
  }
});

test("expired sessions can be peeked and other accounts are rejected", async () => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
  process.env.DEMO_MODE = "false";
  process.env.ALLOWED_EMAILS = "fetcho@firstduecom.com";
  const { createSession, readSession } = await import("./session.ts");
  const expired = await createSession({
    email: "fetcho@firstduecom.com",
    name: "Eric",
    stage: "full",
    demo: false,
    exp: Date.now() - 1000,
  });
  assert.equal(await readSession(expired), null);
  assert.equal((await readSession(expired, { allowExpired: true }))?.email, "fetcho@firstduecom.com");
  const stranger = await createSession({
    email: "someone@example.com",
    name: "Someone",
    stage: "full",
    demo: false,
    exp: Date.now() + 60_000,
  });
  assert.equal(await readSession(stranger), null);
  delete process.env.ALLOWED_EMAILS;
});

test("backup codes are single use and ignore dashes", async () => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
  const { generateBackupCodes, hashBackupCode, backupCodeMatches } = await import("./crypto.ts");
  const [code] = generateBackupCodes(1);
  const hash = hashBackupCode(code);
  assert.equal(backupCodeMatches(code.toLowerCase().replace("-", " "), hash), true);
  assert.equal(backupCodeMatches("ZZZZ-ZZZZ", hash), false);
});
