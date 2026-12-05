import { demoMode } from "../config";
import { dateKey } from "../time";
import { UserFacingError } from "../errors";
import { store } from "../store";
import { ensureCrmLists, markPresence, recordAudit } from "./audit";
import { storedBirthdayAllowed } from "./birthday";
import { storedDealValueAllowed } from "./money";
import { upsertTeamMember } from "./mutate";
import { buildSeed } from "./seed";
import type { CrmDb } from "./types";

const KEY = "crm:database";

function emptyDb(): CrmDb {
  return { version: 1, companies: [], contacts: [], deals: [], team: [], audit: [], presence: [] };
}

function parseDb(raw: string): CrmDb {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new UserFacingError("The CRM data could not be read.", 500);
  }
  if (!parsed || typeof parsed !== "object") throw new UserFacingError("The CRM data could not be read.", 500);
  const db = parsed as CrmDb;
  if (!Array.isArray(db.deals) || !Array.isArray(db.companies) || !Array.isArray(db.contacts) || !Array.isArray(db.team)) {
    throw new UserFacingError("The CRM data could not be read.", 500);
  }
  for (const deal of db.deals) {
    if (!deal || typeof deal !== "object" || !storedDealValueAllowed(deal.value)) {
      throw new UserFacingError("The CRM data could not be read.", 500);
    }
  }
  for (const contact of db.contacts) {
    if (!contact || typeof contact !== "object") continue;
    const row = contact as { birthday?: unknown };
    if (!storedBirthdayAllowed(row.birthday)) {
      throw new UserFacingError("The CRM data could not be read.", 500);
    }
    if (row.birthday == null) delete row.birthday;
  }
  db.version = 1;
  ensureCrmLists(db);
  return db;
}

export function readStoredCrm(raw: string): CrmDb {
  return parseDb(raw);
}

export async function loadCrm(): Promise<CrmDb> {
  const raw = await store.get(KEY);
  if (!raw) {
    if (demoMode()) {
      const seeded = buildSeed(dateKey(new Date()));
      await saveCrm(seeded);
      return seeded;
    }
    return emptyDb();
  }
  return parseDb(raw);
}

export async function saveCrm(db: CrmDb): Promise<void> {
  await store.set(KEY, JSON.stringify(db));
}

export async function mutateCrm<T>(change: (db: CrmDb) => T): Promise<{ db: CrmDb; result: T }> {
  const db = await loadCrm();
  const result = change(db);
  await saveCrm(db);
  return { db, result };
}

export async function ensureMember(db: CrmDb, input: { email: string; name: string }): Promise<CrmDb> {
  const before = db.team.length;
  const existing = db.team.find((member) => member.email === input.email.toLowerCase());
  upsertTeamMember(db, input);
  if (!existing || db.team.length !== before) await saveCrm(db);
  return db;
}

export async function recordSignIn(person: { email: string; name: string }, now = new Date()): Promise<void> {
  const db = await loadCrm();
  markPresence(db, person, "signin", now);
  recordAudit(db, {
    at: now.toISOString(),
    actorEmail: person.email,
    actorName: person.name,
    action: "session.signin",
    summary: `${person.name} signed in.`,
  });
  await saveCrm(db);
}

export async function resetDemoData(): Promise<CrmDb> {
  if (!demoMode()) throw new UserFacingError("Sample data can only be reset while DEMO_MODE is on.", 403);
  const db = buildSeed(dateKey(new Date()));
  await saveCrm(db);
  return db;
}
