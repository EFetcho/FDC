import { decryptString, encryptString } from "./crypto";
import { store } from "./store";

export type UserRecord = {
  email: string;
  name: string;
  googleSub: string;
  refreshTokenEnc?: string;
};

function userKey(email: string): string {
  return `user:${email.toLowerCase()}`;
}

export function emptyUser(email: string): UserRecord {
  return { email: email.toLowerCase(), name: "", googleSub: "" };
}

export async function getUser(email: string): Promise<UserRecord> {
  const raw = await store.get(userKey(email));
  if (!raw) return emptyUser(email);
  try {
    const parsed = JSON.parse(raw) as UserRecord;
    return { ...emptyUser(email), ...parsed, email: email.toLowerCase() };
  } catch {
    return emptyUser(email);
  }
}

export async function saveUser(user: UserRecord): Promise<void> {
  const email = user.email.toLowerCase();
  await store.set(userKey(email), JSON.stringify({ ...user, email }));
}

export function readSecret(enc: string | undefined): string | null {
  if (!enc) return null;
  return decryptString(enc);
}

export function writeSecret(value: string): string {
  return encryptString(value);
}

export async function hiddenDrafts(email: string): Promise<Set<string>> {
  const members = await store.smembers(`drafts:hidden:${email.toLowerCase()}`);
  return new Set(members);
}

export async function hideDraft(email: string, id: string): Promise<void> {
  await store.sadd(`drafts:hidden:${email.toLowerCase()}`, id);
}

export async function unhideDraft(email: string, id: string): Promise<void> {
  await store.srem(`drafts:hidden:${email.toLowerCase()}`, id);
}

