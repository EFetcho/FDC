import assert from "node:assert/strict";
import test from "node:test";
import { GOOGLE_SCOPES, IDENTITY_SCOPES } from "../config.ts";
import { limitedMiddlewareDecision } from "../permissions.ts";
import type { Session } from "../types.ts";
import type { CrmSession } from "../crm/session.ts";
import type { TeamMember } from "../crm/types.ts";
import {
  crmSessionMayOpenTasks,
  needsOperationsSession,
  operationsSessionMayOpenTasks,
  resolveTasksAccess,
} from "./access.ts";

const ERIC = "fetcho@firstduecom.com";
const DAJNOWSKI = "dajnowski@firstduecom.com";
const NIX = "nix@firstduecom.com";
const OCHOA = "ochoa@firstduecom.com";
const SALES = "jordan.hale@firstduecom.com";

function ops(email: string, stage: Session["stage"] = "full", demo = false): Session {
  return { email, name: email.split("@")[0] ?? email, stage, demo, exp: Date.now() + 60_000 };
}

function crm(email: string, role: CrmSession["role"], demo = false): CrmSession {
  return { email, name: email.split("@")[0] ?? email, role, demo, exp: Date.now() + 60_000 };
}

const team: TeamMember[] = [
  { email: ERIC, name: "Eric", role: "ADMIN", slackUserId: "" },
  { email: DAJNOWSKI, name: "John Dajnowski", role: "SALES", slackUserId: "" },
  { email: SALES, name: "Jordan Hale", role: "SALES", slackUserId: "" },
];

test("Tasks does not need an extra Google scope beyond the dashboard sign-in", () => {
  assert.deepEqual(IDENTITY_SCOPES, ["openid", "email", "profile"]);
  assert.equal(GOOGLE_SCOPES.includes("openid"), true);
  assert.equal(
    GOOGLE_SCOPES.some((scope) => /slack|tasks/i.test(scope)),
    false,
  );
});

test("a finished operations session opens Tasks without a second CRM sign-in", () => {
  assert.equal(operationsSessionMayOpenTasks(ops(ERIC)), true);
  const session = resolveTasksAccess({ crm: null, ops: ops(ERIC), team });
  assert.equal(session?.email, ERIC);
  assert.equal(session?.role, "ADMIN");
  assert.equal(resolveTasksAccess({ crm: null, ops: ops(SALES), team })?.email, SALES);
  assert.equal(resolveTasksAccess({ crm: null, ops: ops(SALES), team })?.role, "SALES");
});

test("a CRM cookie still opens Tasks for Sales accounts that never used the operations dashboard", () => {
  assert.equal(crmSessionMayOpenTasks(crm(SALES, "SALES")), true);
  assert.equal(crmSessionMayOpenTasks(crm(DAJNOWSKI, "SALES")), true);
  const session = resolveTasksAccess({ crm: crm(SALES, "SALES"), ops: null, team });
  assert.equal(session?.email, SALES);
  assert.equal(resolveTasksAccess({ crm: crm(DAJNOWSKI, "SALES"), ops: ops(ERIC), team })?.email, DAJNOWSKI);
});

test("warehouse grants still need the operations session, and a CRM cookie alone is not enough", () => {
  assert.equal(needsOperationsSession(NIX), true);
  assert.equal(needsOperationsSession(OCHOA), true);
  assert.equal(crmSessionMayOpenTasks(crm(NIX, "WAREHOUSE")), false);
  assert.equal(operationsSessionMayOpenTasks(ops(NIX)), true);
  assert.equal(resolveTasksAccess({ crm: crm(NIX, "WAREHOUSE"), ops: null, team }), null);
  assert.equal(resolveTasksAccess({ crm: null, ops: ops(NIX), team })?.email, NIX);
  assert.equal(resolveTasksAccess({ crm: null, ops: ops(NIX), team })?.role, "WAREHOUSE");
  assert.deepEqual(limitedMiddlewareDecision("/tasks", "full", NIX), { type: "next" });
  assert.deepEqual(limitedMiddlewareDecision("/crm", "full", NIX), { type: "redirect", path: "/warehouse" });
});

test("unfinished, demo, or signed-out sessions cannot open Tasks", () => {
  assert.equal(operationsSessionMayOpenTasks(null), false);
  assert.equal(operationsSessionMayOpenTasks(ops(ERIC, "pending")), false);
  assert.equal(operationsSessionMayOpenTasks(ops(ERIC, "verify")), false);
  assert.equal(operationsSessionMayOpenTasks(ops("demo@fdcav.com", "full", true)), false);
  assert.equal(operationsSessionMayOpenTasks(ops("eric@fdcav.com")), false);
  assert.equal(resolveTasksAccess({ crm: null, ops: null, team }), null);
  assert.equal(resolveTasksAccess({ crm: null, ops: ops(ERIC, "pending"), team }), null);
  assert.equal(crmSessionMayOpenTasks(null), false);
});

test("listed CRM access rules stay the same for Tasks", () => {
  assert.equal(needsOperationsSession(DAJNOWSKI), false);
  assert.equal(operationsSessionMayOpenTasks(ops(DAJNOWSKI)), true);
  assert.equal(limitedMiddlewareDecision("/tasks", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/tasks", "full", NIX).type, "next");
  assert.equal(limitedMiddlewareDecision("/financials", "full", NIX).type, "redirect");
});
