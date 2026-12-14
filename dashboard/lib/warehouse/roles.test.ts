import assert from "node:assert/strict";
import test from "node:test";
import { resolveRole } from "../crm/access.ts";
import { CRM_TEAM_KEY, loadTeam, saveCrm } from "../crm/db.ts";
import type { CrmDb, TeamMember } from "../crm/types.ts";
import { CRM_PL_VIEW, WAREHOUSE_LASSO_WRITE, hasPermission, type NamedPermission } from "../permissions.ts";
import { store } from "../store.ts";
import { canOpenWarehouse, isWarehouseOnly } from "./access.ts";
import { lassoWritesEnabledFor } from "./lasso.ts";

const ERIC = "fetcho@fdcav.com";
const ERIC_ALT = "fetcho@firstduecom.com";
const JORDAN = "jordan.hale@fdcav.com";
const ALEX = "alex.ruiz@fdcav.com";
const DAJNOWSKI = "dajnowski@firstduecom.com";
const NIX = "nix@firstduecom.com";
const OCHOA = "ochoa@firstduecom.com";
const STRANGER = "stranger@fdcav.com";

function team(): TeamMember[] {
  return [
    { email: ERIC, name: "Eric", role: "SALES", slackUserId: "" },
    { email: JORDAN, name: "Jordan", role: "SALES", slackUserId: "" },
    { email: ALEX, name: "Alex", role: "WAREHOUSE", slackUserId: "" },
    { email: DAJNOWSKI, name: "John Dajnowski", role: "ADMIN", slackUserId: "U1" },
    { email: NIX, name: "John Nix", role: "ADMIN", slackUserId: "" },
    { email: "priya.shah@fdcav.com", name: "Priya", role: "ADMIN", slackUserId: "" },
  ];
}

function database(members: TeamMember[]): CrmDb {
  return { version: 1, companies: [], contacts: [], deals: [], team: members, audit: [], presence: [] };
}

const PEOPLE = [ERIC, ERIC_ALT, JORDAN, ALEX, DAJNOWSKI, NIX, OCHOA, STRANGER];
const PERMISSIONS: NamedPermission[] = [CRM_PL_VIEW, WAREHOUSE_LASSO_WRITE];

test("warehouse roles from the small team key match the full CRM record", async () => {
  const previousDb = await store.get("crm:database");
  const previousTeam = await store.get(CRM_TEAM_KEY);
  const previousWrites = process.env.LASSO_WRITES_ENABLED;
  process.env.LASSO_WRITES_ENABLED = "true";
  const members = team();
  const db = {
    ...database(members),
    deals: Array.from({ length: 40 }, (_, index) => ({ id: `deal-${index}`, notes: "x".repeat(2000) })),
  } as CrmDb;
  try {
    await saveCrm(db);
    const savedTeam = await store.get(CRM_TEAM_KEY);
    const savedDb = JSON.stringify(db);
    assert.ok(savedTeam);
    assert.equal(savedTeam.includes("\"deals\""), false);
    assert.equal(savedTeam.includes("notes"), false);
    assert.ok(savedDb.length > 50_000);
    assert.ok(savedTeam.length * 20 < savedDb.length);

    await store.set("crm:database", "{not-json");
    const fromKey = await loadTeam();
    for (const email of PEOPLE) {
      const full = resolveRole(email, members);
      const small = resolveRole(email, fromKey);
      assert.equal(small, full, email);
      for (const permission of PERMISSIONS) {
        assert.equal(
          hasPermission({ email, role: small }, permission),
          hasPermission({ email, role: full }, permission),
          `${email} ${permission}`,
        );
      }
      assert.equal(
        lassoWritesEnabledFor({ email, role: small }),
        lassoWritesEnabledFor({ email, role: full }),
        email,
      );
      assert.equal(canOpenWarehouse({ email, role: small }), canOpenWarehouse({ email, role: full }));
      assert.equal(isWarehouseOnly({ email, role: small }), isWarehouseOnly({ email, role: full }));
    }
    assert.equal(resolveRole(NIX, fromKey), "WAREHOUSE");
    assert.equal(resolveRole(OCHOA, fromKey), "WAREHOUSE");
    assert.equal(resolveRole(ERIC, fromKey), "SALES");
    assert.equal(hasPermission({ email: NIX, role: resolveRole(NIX, fromKey) }, WAREHOUSE_LASSO_WRITE), true);
    assert.equal(hasPermission({ email: OCHOA, role: resolveRole(OCHOA, fromKey) }, WAREHOUSE_LASSO_WRITE), false);
    assert.equal(hasPermission({ email: JORDAN, role: resolveRole(JORDAN, fromKey) }, CRM_PL_VIEW), true);
    assert.equal(hasPermission({ email: ALEX, role: resolveRole(ALEX, fromKey) }, CRM_PL_VIEW), false);

    const promoted = database(members.map((member) => (member.email === JORDAN ? { ...member, role: "ADMIN" as const } : member)));
    await saveCrm(promoted);
    await store.set("crm:database", "{still-broken");
    assert.equal(resolveRole(JORDAN, await loadTeam()), "ADMIN");
    assert.equal(resolveRole(JORDAN, promoted.team), resolveRole(JORDAN, await loadTeam()));

    await saveCrm(promoted);
    await store.del(CRM_TEAM_KEY);
    assert.equal(resolveRole(JORDAN, await loadTeam()), resolveRole(JORDAN, promoted.team));
    assert.equal(resolveRole(ALEX, await loadTeam()), "WAREHOUSE");
  } finally {
    if (previousDb == null) await store.del("crm:database");
    else await store.set("crm:database", previousDb);
    if (previousTeam == null) await store.del(CRM_TEAM_KEY);
    else await store.set(CRM_TEAM_KEY, previousTeam);
    if (previousWrites === undefined) delete process.env.LASSO_WRITES_ENABLED;
    else process.env.LASSO_WRITES_ENABLED = previousWrites;
  }
});
