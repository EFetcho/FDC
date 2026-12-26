import assert from "node:assert/strict";
import test from "node:test";
import { gmailIosConversationLink, gmailWebDraftLink, gmailWebFollowUpLink } from "./gmail.ts";

test("gmailIosConversationLink converts a hex thread id to decimal", () => {
  const threadId = "18c5e2a1b3d4f001";
  const decimal = BigInt("0x" + threadId).toString(10);
  assert.equal(
    gmailIosConversationLink(threadId, "eric@fdcav.com"),
    `googlegmail://conversation/?conversationID=thread-f:${decimal}&account=eric%40fdcav.com`,
  );
  assert.equal(decimal, "1785082011456958465");
});

test("gmailIosConversationLink URL-encodes the account email", () => {
  const link = gmailIosConversationLink("abc123", "eric+ops@firstduecom.com");
  assert.equal(
    link,
    `googlegmail://conversation/?conversationID=thread-f:${BigInt("0xabc123").toString(10)}&account=eric%2Bops%40firstduecom.com`,
  );
});

test("gmailIosConversationLink trims hex ids and accepts mixed case", () => {
  const mixed = gmailIosConversationLink("  18C5E2A1B3D4F001  ", "eric@fdcav.com");
  const lower = gmailIosConversationLink("18c5e2a1b3d4f001", "eric@fdcav.com");
  assert.equal(mixed, lower);
});

test("gmailIosConversationLink returns undefined for missing or non-hex input", () => {
  assert.equal(gmailIosConversationLink(undefined, "eric@fdcav.com"), undefined);
  assert.equal(gmailIosConversationLink("", "eric@fdcav.com"), undefined);
  assert.equal(gmailIosConversationLink("   ", "eric@fdcav.com"), undefined);
  assert.equal(gmailIosConversationLink("demo-fu-1", "eric@fdcav.com"), undefined);
  assert.equal(gmailIosConversationLink("18c5e2a1b3d4f00g", "eric@fdcav.com"), undefined);
  assert.equal(gmailIosConversationLink("18c5e2a1b3d4f001", ""), undefined);
});

test("web Gmail links use authuser instead of /u/0/", () => {
  const email = "eric+ops@fdcav.com";
  assert.equal(
    gmailWebFollowUpLink("18c5e2a1b3d4f001", email),
    "https://mail.google.com/mail/?authuser=eric%2Bops%40fdcav.com#all/18c5e2a1b3d4f001",
  );
  assert.equal(
    gmailWebDraftLink("msg-123", email),
    "https://mail.google.com/mail/?authuser=eric%2Bops%40fdcav.com#drafts?compose=msg-123",
  );
  assert.equal(
    gmailWebDraftLink(undefined, email),
    "https://mail.google.com/mail/?authuser=eric%2Bops%40fdcav.com#drafts",
  );
});
