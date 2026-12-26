import assert from "node:assert/strict";
import test from "node:test";
import { limitedMiddlewareDecision } from "../permissions.ts";
import type { Session } from "../types.ts";
import {
  crmSessionCanOpenCrm,
  crmSessionFromOperations,
  operationsSessionMayEnterCrm,
  resolveCrmAccess,
} from "./ops-access.ts";
import type { CrmSession } from "./session.ts";
import type { TeamMember } from "./types.ts";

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

test("a finished operations session for Eric can open the CRM with his saved role", () => {
  assert.equal(operationsSessionMayEnterCrm(ops(ERIC)), true);
  const session = resolveCrmAccess({ crm: null, ops: ops(ERIC), team });
  assert.equal(session?.email, ERIC);
  assert.equal(session?.role, "ADMIN");
  assert.equal(session?.demo, false);
  assert.equal(crmSessionCanOpenCrm(session), true);
});

test("a CRM cookie still wins over an operations session, including standalone CRM sign-in", () => {
  const cookie = crm(DAJNOWSKI, "SALES");
  const session = resolveCrmAccess({ crm: cookie, ops: ops(ERIC), team });
  assert.equal(session, cookie);
  assert.equal(crmSessionCanOpenCrm(session), true);
  assert.equal(resolveCrmAccess({ crm: crm(SALES, "SALES"), ops: null, team })?.email, SALES);
});

test("operations sessions that are unfinished, demo-preview, or off-domain cannot open the CRM", () => {
  assert.equal(operationsSessionMayEnterCrm(null), false);
  assert.equal(operationsSessionMayEnterCrm(ops(ERIC, "pending")), false);
  assert.equal(operationsSessionMayEnterCrm(ops(ERIC, "verify")), false);
  assert.equal(operationsSessionMayEnterCrm(ops("demo@fdcav.com")), false);
  assert.equal(operationsSessionMayEnterCrm(ops("eric@fdcav.com")), false);
  assert.equal(resolveCrmAccess({ crm: null, ops: ops(ERIC, "pending"), team }), null);
  assert.equal(resolveCrmAccess({ crm: null, ops: null, team }), null);
});

test("warehouse-only operations accounts cannot open the CRM through the shared session", () => {
  assert.equal(operationsSessionMayEnterCrm(ops(NIX)), false);
  assert.equal(operationsSessionMayEnterCrm(ops(OCHOA)), false);
  assert.equal(resolveCrmAccess({ crm: null, ops: ops(NIX), team }), null);
  assert.equal(resolveCrmAccess({ crm: null, ops: ops(OCHOA), team }), null);
  assert.equal(crmSessionCanOpenCrm(crm(NIX, "WAREHOUSE")), false);
  assert.equal(crmSessionCanOpenCrm(crm(OCHOA, "SALES")), false);
  assert.deepEqual(limitedMiddlewareDecision("/crm", "full", NIX), { type: "redirect", path: "/warehouse" });
  assert.deepEqual(limitedMiddlewareDecision("/crm/deals/1", "full", NIX), { type: "redirect", path: "/warehouse" });
  assert.equal(limitedMiddlewareDecision("/api/crm/deals", "full", NIX).type, "json");
  assert.equal(limitedMiddlewareDecision("/crm", "full", DAJNOWSKI).type, "next");
});

test("CRM role checks still apply after an operations session is accepted", () => {
  const salesOps = resolveCrmAccess({
    crm: null,
    ops: ops(SALES),
    team,
  });
  assert.equal(salesOps?.role, "SALES");
  assert.equal(crmSessionCanOpenCrm(salesOps), true);
  assert.equal(salesOps?.role === "ADMIN", false);

  const warehouseCrew = crmSessionFromOperations(ops("alex.ruiz@firstduecom.com"), [
    { email: "alex.ruiz@firstduecom.com", name: "Alex Ruiz", role: "WAREHOUSE", slackUserId: "" },
  ]);
  assert.equal(warehouseCrew.role, "WAREHOUSE");
  assert.equal(crmSessionCanOpenCrm(warehouseCrew), false);

  const owner = crmSessionFromOperations(ops(ERIC), []);
  assert.equal(owner.role, "ADMIN");
  assert.equal(crmSessionCanOpenCrm(owner), true);
});

test("a listed CRM account keeps standalone CRM access and is not treated as warehouse-only", () => {
  assert.equal(operationsSessionMayEnterCrm(ops(DAJNOWSKI)), true);
  const fromOps = resolveCrmAccess({ crm: null, ops: ops(DAJNOWSKI), team });
  assert.equal(fromOps?.role, "SALES");
  assert.equal(crmSessionCanOpenCrm(fromOps), true);
  assert.equal(crmSessionCanOpenCrm(crm(DAJNOWSKI, "SALES")), true);
});
