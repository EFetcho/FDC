import assert from "node:assert/strict";
import test from "node:test";
import { UserFacingError } from "./errors.ts";
import {
  GOOGLE_ACCESS_EXPIRED,
  GOOGLE_RATE_LIMITED,
  isGoogleRateLimit,
  userFacingGoogleError,
} from "./google.ts";

const GMAIL_RATE_LIMIT_BODY = JSON.stringify({
  error: {
    code: 403,
    message:
      "Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user' of service 'gmail.googleapis.com' for consumer 'project_number:123'.",
    errors: [
      {
        message:
          "Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user' of service 'gmail.googleapis.com'.",
        domain: "usageLimits",
        reason: "rateLimitExceeded",
      },
    ],
    status: "PERMISSION_DENIED",
  },
});

test("Gmail 403 rateLimitExceeded is classified as a quota error, not a permissions error", () => {
  assert.equal(isGoogleRateLimit(403, GMAIL_RATE_LIMIT_BODY), true);
  const error = userFacingGoogleError(403, GMAIL_RATE_LIMIT_BODY);
  assert.equal(error instanceof UserFacingError, true);
  assert.equal(error.status, 429);
  assert.equal(error.message, GOOGLE_RATE_LIMITED);
  assert.equal(error.message.includes("Sign out"), false);
});

test("userRateLimitExceeded and Quota exceeded on 403 are rate limits", () => {
  assert.equal(isGoogleRateLimit(403, '{"reason":"userRateLimitExceeded"}'), true);
  assert.equal(isGoogleRateLimit(403, "Quota exceeded for quota metric 'Queries'"), true);
  const error = userFacingGoogleError(403, '{"errors":[{"reason":"userRateLimitExceeded"}]}');
  assert.equal(error.status, 429);
  assert.equal(error.message, GOOGLE_RATE_LIMITED);
});

test("HTTP 429 from Google is a rate limit even without a quota body", () => {
  assert.equal(isGoogleRateLimit(429, ""), true);
  const error = userFacingGoogleError(429, "Too Many Requests");
  assert.equal(error.status, 429);
  assert.equal(error.message, GOOGLE_RATE_LIMITED);
});

test("a real Google 403 still asks the user to re-allow Calendar, Gmail, and Sheets", () => {
  const body = JSON.stringify({
    error: {
      code: 403,
      message: "Insufficient Permission",
      errors: [{ reason: "insufficientPermissions", domain: "global" }],
    },
  });
  assert.equal(isGoogleRateLimit(403, body), false);
  const error = userFacingGoogleError(403, body);
  assert.equal(error.status, 403);
  assert.match(error.message, /Google blocked this/);
  assert.match(error.message, /allow Calendar, Gmail, and Sheets/);
});

test("401 and invalid_grant still mean Google access expired", () => {
  assert.equal(userFacingGoogleError(401, "").message, GOOGLE_ACCESS_EXPIRED);
  assert.equal(userFacingGoogleError(400, "invalid_grant").message, GOOGLE_ACCESS_EXPIRED);
});
