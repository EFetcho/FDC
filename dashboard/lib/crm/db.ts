import { demoMode } from "../config";
import { dateKey } from "../time";
import { UserFacingError } from "../errors";
import { store } from "../store";
import { ensureCrmLists, markPresence, recordAudit } from "./audit";
import { storedBirthdayAllowed } from "./birthday";
import { storedDealValueAllowed } from "./money";
import { upsertTeamMember } from "./mutate";
import { buildSeed } from "./seed";
import type { CrmDb, Role, TeamMember } from "./types";

const KEY = "crm:database";
const REV_KEY = "crm:database:rev";
const SAVE_TRIES = 12;
/** Team rows only. Warehouse role checks read this instead of the full CRM blob. */
export const CRM_TEAM_KEY = "crm:team";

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

export function teamSnapshot(team: TeamMember[]): TeamMember[] {
  return team.map((member) => ({
    email: member.email,
    name: member.name,
    role: member.role,
    slackUserId: member.slackUserId,
  }));
}

function isRole(value: unknown): value is Role {
  return value === "ADMIN" || value === "SALES" || value === "WAREHOUSE";
}

function parseTeam(raw: string): TeamMember[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const team: TeamMember[] = [];
    for (const value of parsed) {
      if (!value || typeof value !== "object") return null;
      const row = value as Partial<TeamMember>;
      if (typeof row.email !== "string" || !row.email.trim() || !isRole(row.role)) return null;
      team.push({
        email: row.email,
        name: typeof row.name === "string" ? row.name : "",
        role: row.role,
        slackUserId: typeof row.slackUserId === "string" ? row.slackUserId : "",
      });
    }
    return team;
  } catch {
    return null;
  }
}

/** The team list resolveRole reads. Falls back to the full CRM record when the small key is missing. */
export async function loadTeam(): Promise<TeamMember[]> {
  const raw = await store.get(CRM_TEAM_KEY);
  if (raw) {
    const parsed = parseTeam(raw);
    if (parsed) return parsed;
  }
  const db = await loadCrm();
  const team = teamSnapshot(db.team);
  await store.set(CRM_TEAM_KEY, JSON.stringify(team)).catch(() => undefined);
  return team;
}

async function writeTeam(db: CrmDb): Promise<void> {
  await store.set(CRM_TEAM_KEY, JSON.stringify(teamSnapshot(db.team)));
}

export async function saveCrm(db: CrmDb): Promise<void> {
  await store.replace(KEY, REV_KEY, JSON.stringify(db));
  await writeTeam(db);
}

export async function mutateCrm<T>(change: (db: CrmDb) => T): Promise<{ db: CrmDb; result: T }> {
  for (let attempt = 0; attempt < SAVE_TRIES; attempt += 1) {
    const rev = await store.getRev(REV_KEY);
    const db = await loadCrm();
    const result = change(db);
    if (await store.cas(KEY, REV_KEY, rev, JSON.stringify(db))) {
      await writeTeam(db);
      return { db, result };
    }
  }
  throw new UserFacingError("Someone else saved the CRM at the same time. Try again.", 409);
}

export async function ensureMember(db: CrmDb, input: { email: string; name: string }): Promise<CrmDb> {
  const before = db.team.length;
  const existing = db.team.find((member) => member.email === input.email.toLowerCase());
  upsertTeamMember(db, input);
  if (!existing || db.team.length !== before) {
    const saved = await mutateCrm((fresh) => {
      upsertTeamMember(fresh, input);
    });
    return saved.db;
  }
  return db;
}

export async function recordSignIn(person: { email: string; name: string }, now = new Date()): Promise<void> {
  await mutateCrm((db) => {
    markPresence(db, person, "signin", now);
    recordAudit(db, {
      at: now.toISOString(),
      actorEmail: person.email,
      actorName: person.name,
      action: "session.signin",
      summary: `${person.name} signed in.`,
    });
  });
}

export async function resetDemoData(): Promise<CrmDb> {
  if (!demoMode()) throw new UserFacingError("Sample data can only be reset while DEMO_MODE is on.", 403);
  const db = buildSeed(dateKey(new Date()));
  await saveCrm(db);
  return db;
}
