import assert from "node:assert/strict";
import test from "node:test";
import { chooseGooglePrompt, googleAuthUrl, loginHintFrom, oauthRetryPrompt, stageAfterGoogleSignIn } from "./auth-flow.ts";

test("google sign-in does not force a password prompt", () => {
  process.env.GOOGLE_CLIENT_ID = "test-client";
  const url = new URL(
    googleAuthUrl("https://dash.firstduecom.com", "state", "verifier", {
      loginHint: "Fetcho@firstduecom.com",
      prompt: "none",
    }),
  );
  assert.equal(url.searchParams.get("prompt"), "none");
  assert.equal(url.searchParams.get("login_hint"), "fetcho@firstduecom.com");
  assert.equal(url.searchParams.get("max_age"), null);
  assert.equal(url.searchParams.has("prompt"), true);
  assert.equal(url.searchParams.get("prompt")?.includes("login"), false);

  const picker = new URL(googleAuthUrl("https://dash.firstduecom.com", "state", "verifier"));
  assert.equal(picker.searchParams.get("prompt"), "select_account");
  assert.equal(picker.searchParams.get("max_age"), null);
  const consent = new URL(
    googleAuthUrl("https://dash.firstduecom.com", "state", "verifier", { prompt: "consent" }),
  );
  assert.equal(consent.searchParams.get("prompt"), "select_account consent");
});

test("silent google sign-in falls back when the browser session is missing", () => {
  assert.equal(chooseGooglePrompt({ loginHint: "fetcho@firstduecom.com", hasRefreshToken: true }), "none");
  assert.equal(chooseGooglePrompt({ loginHint: "fetcho@firstduecom.com", hasRefreshToken: false }), "select_account");
  assert.equal(chooseGooglePrompt({ hasRefreshToken: false }), "select_account");
  assert.equal(chooseGooglePrompt({ forced: "select_account", loginHint: "fetcho@firstduecom.com", hasRefreshToken: true }), "select_account");
  assert.equal(chooseGooglePrompt({ forced: "login", loginHint: "fetcho@firstduecom.com", hasRefreshToken: true }), "none");
  assert.equal(chooseGooglePrompt({ forced: "login", hasRefreshToken: false }), "select_account");
  assert.equal(chooseGooglePrompt({ forced: "consent", hasRefreshToken: true }), "consent");
  assert.equal(oauthRetryPrompt("login_required", "none"), "select_account");
  assert.equal(oauthRetryPrompt("interaction_required", "none"), "select_account");
  assert.equal(oauthRetryPrompt("consent_required", "none"), "consent");
  assert.equal(oauthRetryPrompt("access_denied", "none"), null);
  assert.equal(oauthRetryPrompt("login_required", "select_account"), null);
});

test("reconnecting google keeps a finished session and still asks a new browser for the authenticator", () => {
  assert.equal(
    stageAfterGoogleSignIn({
      existing: { email: "fetcho@firstduecom.com", stage: "full", demo: false },
      email: "Fetcho@firstduecom.com",
      authenticatorEnrolled: true,
    }),
    "full",
  );
  assert.equal(
    stageAfterGoogleSignIn({
      existing: { email: "fetcho@fdcav.com", stage: "full", demo: false },
      email: "fetcho@firstduecom.com",
      authenticatorEnrolled: true,
    }),
    "verify",
  );
  assert.equal(
    stageAfterGoogleSignIn({
      existing: null,
      email: "fetcho@firstduecom.com",
      authenticatorEnrolled: true,
    }),
    "verify",
  );
  assert.equal(
    stageAfterGoogleSignIn({
      existing: { email: "fetcho@firstduecom.com", stage: "full", demo: true },
      email: "fetcho@firstduecom.com",
      authenticatorEnrolled: false,
    }),
    "pending",
  );
});

test("login hint stays on the allow list", () => {
  const previous = process.env.ALLOWED_EMAILS;
  process.env.ALLOWED_EMAILS = "fetcho@fdcav.com,fetcho@firstduecom.com";
  assert.equal(loginHintFrom({ email: "fetcho@fdcav.com", demo: false }, undefined), "fetcho@fdcav.com");
  assert.equal(loginHintFrom({ email: "demo@fdcav.com", demo: true }, "fetcho@firstduecom.com"), "fetcho@firstduecom.com");
  assert.equal(loginHintFrom({ email: "nix@firstduecom.com", demo: false }, undefined), "nix@firstduecom.com");
  assert.equal(loginHintFrom(null, "other@example.com"), undefined);
  if (previous === undefined) delete process.env.ALLOWED_EMAILS;
  else process.env.ALLOWED_EMAILS = previous;
});
