import assert from "node:assert/strict";
import test from "node:test";
import { store } from "../store.ts";
import { loadCrm, mutateCrm, saveCrm } from "./db.ts";
import type { CrmDb } from "./types.ts";

function empty(): CrmDb {
  return {
    version: 1,
    companies: [],
    contacts: [],
    deals: [],
    team: [{ email: "fetcho@firstduecom.com", name: "Eric", role: "ADMIN", slackUserId: "" }],
    audit: [],
    presence: [],
  };
}

test("two CRM saves at the same time both stay", async () => {
  const previous = await store.get("crm:database");
  const previousTeam = await store.get("crm:team");
  try {
    await saveCrm(empty());
    await Promise.all([
      mutateCrm((db) => {
        db.companies.push({ id: "co-a", name: "Embassy", city: "Fort Wayne, IN" });
      }),
      mutateCrm((db) => {
        db.companies.push({ id: "co-b", name: "Clyde", city: "Fort Wayne, IN" });
      }),
    ]);
    const db = await loadCrm();
    assert.deepEqual(
      db.companies.map((company) => company.id).sort(),
      ["co-a", "co-b"],
    );
  } finally {
    if (previous == null) await store.del("crm:database");
    else await store.set("crm:database", previous);
    if (previousTeam == null) await store.del("crm:team");
    else await store.set("crm:team", previousTeam);
  }
});
