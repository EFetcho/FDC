import { allowedEmails } from "./config";
import { UserFacingError } from "./errors";
import {
  headerBag,
  isEmergencyServicesQuickBooks,
  isEventDivisionQuickBooks,
  isNewsletter,
  looksLikeQuickBooks,
  shouldKeepFollowUp,
} from "./followups";
import { googleFetch } from "./google";
import { SIGN_IN_EMAIL_ALIASES } from "./permissions";
import { dateKey, formatWhen } from "./time";
import { emailsIn, personFromHeader } from "./text";
import type { DraftItem, FollowUpItem } from "./types";
import { hiddenDrafts, hideDraft, unhideDraft } from "./user";

/**
 * Gmail access for drafts and follow-ups.
 * This module never sends mail. There is no call to messages.send or drafts.send.
 */

const SEND_BLOCK = /\/(messages|drafts)\/send\b/;

type GmailHeader = { name?: string; value?: string };
type GmailMessage = {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: { headers?: GmailHeader[]; mimeType?: string; body?: { data?: string }; parts?: GmailPart[] };
};
type GmailPart = { mimeType?: string; body?: { data?: string }; parts?: GmailPart[] };
type GmailThread = { id?: string; snippet?: string; messages?: GmailMessage[] };
type GmailDraft = { id?: string; message?: GmailMessage };

async function gmail(email: string, path: string, init?: RequestInit): Promise<Response> {
  if (SEND_BLOCK.test(path)) {
    throw new UserFacingError("Sending email is turned off in this dashboard.", 403);
  }
  const url = path.startsWith("https://") ? path : `https://gmail.googleapis.com/gmail/v1/users/me${path}`;
  return googleFetch(email, url, init);
}

async function gmailJson<T>(email: string, path: string, init?: RequestInit): Promise<T> {
  const response = await gmail(email, path, init);
  return (await response.json()) as T;
}

function decodeB64(data: string): string {
  const padded = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64").toString("utf8");
}

function plainText(part: GmailPart | undefined, depth = 0): string {
  if (!part || depth > 6) return "";
  if (part.mimeType === "text/plain" && part.body?.data) return decodeB64(part.body.data);
  for (const child of part.parts ?? []) {
    const text = plainText(child, depth + 1);
    if (text) return text;
  }
  return "";
}

function messageTime(message: GmailMessage): Date | null {
  if (message.internalDate) {
    const date = new Date(Number(message.internalDate));
    if (!Number.isNaN(date.getTime())) return date;
  }
  const raw = headerBag(message.payload?.headers).date;
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function ericAddresses(signedInEmail: string): Set<string> {
  const addresses = new Set(
    [...allowedEmails(), signedInEmail.toLowerCase()].map((email) => email.toLowerCase()),
  );
  for (const [alias, canonical] of Object.entries(SIGN_IN_EMAIL_ALIASES)) {
    if (addresses.has(alias) || addresses.has(canonical)) {
      addresses.add(alias);
      addresses.add(canonical);
    }
  }
  if (addresses.has("fetcho@firstduecom.com") || addresses.has("fetcho@fdcav.com")) {
    addresses.add("eric@firstduecom.com");
    addresses.add("eric@fdcav.com");
  }
  return addresses;
}

function isFromEric(from: string, eric: Set<string>): boolean {
  return emailsIn(from).some((address) => eric.has(address));
}

function gmailWebMailBase(email: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}`;
}

export function gmailWebFollowUpLink(threadId: string, email: string): string {
  return `${gmailWebMailBase(email)}#all/${threadId}`;
}

export function gmailWebDraftLink(messageId: string | undefined, email: string): string {
  const base = gmailWebMailBase(email);
  return messageId ? `${base}#drafts?compose=${messageId}` : `${base}#drafts`;
}

export function gmailIosConversationLink(threadId: string | undefined, email: string): string | undefined {
  const id = threadId?.trim();
  if (!id || !/^[0-9a-f]+$/i.test(id) || !email) return undefined;
  const decimal = BigInt("0x" + id).toString(10);
  return `googlegmail://conversation/?conversationID=thread-f:${decimal}&account=${encodeURIComponent(email)}`;
}

export async function loadDrafts(email: string): Promise<DraftItem[]> {
  const hidden = await hiddenDrafts(email);
  const list = await gmailJson<{ drafts?: GmailDraft[]; nextPageToken?: string }>(
    email,
    "/drafts?maxResults=30",
  );
  const drafts = (list.drafts ?? []).filter((draft) => draft.id && !hidden.has(draft.id));
  const detailed = await mapPool(drafts, 5, async (draft) => {
    try {
      return await gmailJson<GmailDraft>(
        email,
        `/drafts/${encodeURIComponent(draft.id!)}?format=metadata&metadataHeaders=Subject&metadataHeaders=To&metadataHeaders=Date`,
      );
    } catch (error) {
      if (error instanceof UserFacingError && error.status === 429) throw error;
      return draft;
    }
  });
  const today = dateKey(new Date());
  return detailed
    .filter((draft) => draft.id && !hidden.has(draft.id))
    .map((draft) => {
      const headers = headerBag(draft.message?.payload?.headers);
      const when = messageTime(draft.message ?? {}) ?? new Date();
      const messageId = draft.message?.id;
      return {
        id: draft.id!,
        subject: headers.subject?.trim() || "(no subject)",
        to: headers.to?.trim() || "(no recipient)",
        dateLabel: formatWhen(when, today),
        link: gmailWebDraftLink(messageId, email),
        iosLink: gmailIosConversationLink(draft.message?.threadId, email),
      };
    });
}

export async function dismissDraft(email: string, id: string): Promise<void> {
  if (!id || id.length > 128) throw new UserFacingError("That draft could not be hidden.");
  await hideDraft(email, id);
}

export async function restoreDraft(email: string, id: string): Promise<void> {
  await unhideDraft(email, id);
}

export async function deleteDraft(email: string, id: string): Promise<void> {
  if (!id || id.length > 128) throw new UserFacingError("That draft could not be deleted.");
  await gmail(email, `/drafts/${encodeURIComponent(id)}`, { method: "DELETE" });
  await hideDraft(email, id);
}

const DONE_LABEL = "Dashboard/Done";

const FOLLOWUP_METADATA_HEADERS = [
  "From",
  "To",
  "Cc",
  "Reply-To",
  "Subject",
  "Date",
  "List-Unsubscribe",
  "List-Id",
  "Precedence",
  "Auto-Submitted",
  "X-Auto-Response-Suppress",
  "X-Autoreply",
  "X-Autorespond",
  "X-Outreach",
  "X-Campaign",
  "X-Campaign-Id",
  "Sender",
  "Content-Type",
]
  .map((name) => `metadataHeaders=${encodeURIComponent(name)}`)
  .join("&");

async function doneLabelId(email: string): Promise<string> {
  const list = await gmailJson<{ labels?: { id?: string; name?: string }[] }>(email, "/labels");
  const existing = (list.labels ?? []).find((label) => label.name === DONE_LABEL);
  if (existing?.id) return existing.id;
  const created = await gmailJson<{ id?: string }>(email, "/labels", {
    method: "POST",
    body: JSON.stringify({
      name: DONE_LABEL,
      labelListVisibility: "labelShow",
      messageListVisibility: "show",
    }),
  });
  if (!created.id) throw new UserFacingError("Gmail did not create the Dashboard/Done label.");
  return created.id;
}

const FOLLOWUP_PRIMARY_QUERY =
  'in:inbox newer_than:14d -category:promotions -category:social -category:forums -category:updates -label:"dashboard/done"';
const FOLLOWUP_UPDATES_QUERY =
  'in:inbox newer_than:14d category:updates -category:promotions -category:social -category:forums -label:"dashboard/done"';

async function listFollowUpThreadIds(email: string, query: string, maxResults: number): Promise<string[]> {
  const list = await gmailJson<{ threads?: { id?: string }[] }>(
    email,
    `/threads?maxResults=${maxResults}&q=${encodeURIComponent(query)}`,
  );
  return (list.threads ?? []).map((thread) => thread.id).filter((id): id is string => Boolean(id));
}

export async function loadFollowUps(email: string): Promise<FollowUpItem[]> {
  const [primaryIds, updateIds] = await Promise.all([
    listFollowUpThreadIds(email, FOLLOWUP_PRIMARY_QUERY, 25),
    listFollowUpThreadIds(email, FOLLOWUP_UPDATES_QUERY, 15),
  ]);
  const seen = new Set<string>();
  const threads = [...primaryIds, ...updateIds].filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const eric = ericAddresses(email);
  const today = dateKey(new Date());
  const loaded = await mapPool(threads, 4, async (threadId) => {
    try {
      const full = await gmailJson<GmailThread>(
        email,
        `/threads/${encodeURIComponent(threadId)}?format=metadata&${FOLLOWUP_METADATA_HEADERS}`,
      );
      return await classifyThread(email, full, eric, today);
    } catch (error) {
      if (error instanceof UserFacingError && error.status === 429) throw error;
      console.error("Skipped a Gmail thread", error instanceof Error ? error.message : error);
      return null;
    }
  });
  return loaded.filter((item): item is FollowUpItem => Boolean(item));
}

async function classifyThread(
  email: string,
  thread: GmailThread,
  eric: Set<string>,
  today: string,
): Promise<FollowUpItem | null> {
  const messages = thread.messages ?? [];
  if (!thread.id || messages.length === 0) return null;
  const last = messages[messages.length - 1];
  const lastHeaders = headerBag(last.payload?.headers);
  const lastMimeType = calendarMimeTypes(last.payload);
  if (isFromEric(lastHeaders.from ?? "", eric)) return null;
  if (messages.some((message) => isNewsletter(headerBag(message.payload?.headers)))) return null;
  const labelIds = last.labelIds ?? [];
  if (labelIds.some((label) => label === "CATEGORY_PROMOTIONS" || label === "CATEGORY_SOCIAL")) {
    return null;
  }

  const subject = messages.map((message) => headerBag(message.payload?.headers).subject ?? "").join("\n");
  const froms = messages.map((message) => headerBag(message.payload?.headers).from ?? "").join("\n");
  const ericParticipated = messages.some((message) =>
    isFromEric(headerBag(message.payload?.headers).from ?? "", eric),
  );
  let blob = `${froms}\n${subject}\n${thread.snippet ?? ""}`;
  if (looksLikeQuickBooks(blob) && !isEmergencyServicesQuickBooks(blob)) {
    const body = await threadBody(email, thread.id);
    blob = `${blob}\n${body}`;
  }
  if (isEmergencyServicesQuickBooks(blob)) return null;

  const subjectLine =
    headerBag(messages[0]?.payload?.headers).subject?.trim() || lastHeaders.subject?.trim() || "(no subject)";
  if (
    !shouldKeepFollowUp({
      lastHeaders,
      subject: `${subjectLine}\n${subject}`,
      snippet: thread.snippet ?? "",
      ericAddresses: eric,
      ericParticipated,
      eventDivisionQuickBooks: isEventDivisionQuickBooks(blob),
      labelIds,
      lastMimeType,
    })
  ) {
    return null;
  }

  const person = personFromHeader(lastHeaders.from ?? "");
  const when = messageTime(last) ?? new Date();
  return {
    id: thread.id,
    from: person.name,
    email: person.email,
    subject: subjectLine,
    snippet: (thread.snippet ?? "").trim(),
    dateLabel: formatWhen(when, today),
    receivedAt: when.toISOString(),
    link: gmailWebFollowUpLink(thread.id, email),
    iosLink: gmailIosConversationLink(thread.id, email),
  };
}

function calendarMimeTypes(
  part: { mimeType?: string; parts?: GmailPart[] } | undefined,
  depth = 0,
): string {
  if (!part || depth > 6) return "";
  const types = part.mimeType ? [part.mimeType] : [];
  for (const child of part.parts ?? []) {
    const nested = calendarMimeTypes(child, depth + 1);
    if (nested) types.push(nested);
  }
  return types.join(" ");
}

async function threadBody(email: string, threadId: string): Promise<string> {
  try {
    const thread = await gmailJson<GmailThread>(email, `/threads/${encodeURIComponent(threadId)}?format=full`);
    return (thread.messages ?? [])
      .map((message) => plainText(message.payload).slice(0, 4000))
      .join("\n")
      .slice(0, 12_000);
  } catch {
    return "";
  }
}

export async function markFollowUpDone(email: string, id: string): Promise<void> {
  if (!id || id.length > 128) throw new UserFacingError("That thread could not be updated.");
  const labelId = await doneLabelId(email);
  await gmail(email, `/threads/${encodeURIComponent(id)}/modify`, {
    method: "POST",
    body: JSON.stringify({ addLabelIds: [labelId] }),
  });
}

export async function undoFollowUp(email: string, id: string): Promise<void> {
  if (!id || id.length > 128) throw new UserFacingError("That thread could not be updated.");
  const labelId = await doneLabelId(email);
  await gmail(email, `/threads/${encodeURIComponent(id)}/modify`, {
    method: "POST",
    body: JSON.stringify({ removeLabelIds: [labelId] }),
  });
}

export async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => worker()));
  return results;
}
