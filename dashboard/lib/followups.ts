/**
 * Decides which inbox threads are real follow-ups.
 * Marketing mail, automated notices, bank/order/shipping mail, generic holiday
 * blasts, cold pitches, and emergency-services QuickBooks estimates/invoices
 * are skipped. Event-division QuickBooks mail, direct human mail to Eric,
 * event/lead mail, and threads Eric already joined are kept.
 */

export type HeaderBag = Record<string, string>;

export type FollowUpDecisionInput = {
  lastHeaders: HeaderBag;
  subject: string;
  snippet: string;
  ericAddresses: Iterable<string>;
  ericParticipated: boolean;
  eventDivisionQuickBooks?: boolean;
  labelIds?: string[];
};

const AUTOMATED_LOCAL_PART =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|orders?|order[-_.]?status|shipping|tracking|receipts?|transaction[-_.]?receipts?|billing|notifications?|automated|alerts?|updates?|newsletter|marketing|mailer|bounce|mailer-daemon|postmaster|fcswebsales|mcinfo|auto[-_.]?confirm)(?:[+._-].*)?$/i;

const CARRIER_OR_RETAIL_DOMAIN =
  /(?:^|\.)(?:ups\.com|fedex\.com|usps\.com|usps\.gov|dhl\.com|ontrac\.com|lasership\.com|amazon\.com|ebay\.com|shopify\.com|squareup\.com|stripe\.com|paypal\.com)$/i;

const AUTOMATED_ACCOUNT_DOMAIN =
  /(?:^|\.)(?:americanexpress\.com|xpresstrak\.com)$/i;

const AUTOMATED_SUBJECT =
  /\b(order confirmation|your order(?:\s+#|\s+number)?|order\s*#\s*\w+|sales order\s*#?\s*\w+|thank you for (?:your )?order(?:ing)?|order (?:placed|status(?: update)?)|has shipped|have shipped|was shipped|has been shipped|have been shipped|partially shipped|shipment (?:update|notification|confirmation)|out for delivery|tracking number|track your (?:package|order|shipment)|package (?:was |has been )?delivered|packages? have shipped|package is coming today|your package is coming|delivery (?:update|notification|confirmation)|payment receipt|your receipt|receipt for your|receipt for (?:settled|authorized) charge|invoice receipt|credit released|weekly account snapshot|statement is ready|large purchase approved|case (?:created|opened)|ticket (?:created|opened)|support ticket|we(?:'ve| have) received your (?:request|ticket|case|order)|verification code|security code|one[- ]time (?:code|passcode|password)|(?:your|the) (?:otp|2fa|login) code|password reset|confirm your email)\b/i;

const HOLIDAY_GREETING_SUBJECT =
  /\b(season'?s greetings|happy holidays|merry christmas|happy new year|happy hanukkah|holiday greetings)\b/i;

const COLD_PITCH_HEADER = /^(x-outreach|x-campaign(?:-id)?|x-mailer-campaign|x-sg-eid|x-mailgun-tag)$/i;

const COLD_PITCH_LANGUAGE =
  /\b(reaching out|quick question|love to connect|i help (?:companies|teams|businesses)|we help (?:companies|teams|businesses)|circle back|just following up|grow your|increase your|lead generation|seo services|paid ads|if this isn'?t (?:a fit|relevant)|not the right person)\b/i;

const COLD_PITCH_OPT_OUT =
  /\b(unsubscribe|opt[- ]out|remove me|stop receiving|if you(?:'d| would) rather not|no longer wish|calendly\.com|book a (?:demo|time)|schedule a demo|15[- ]min(?:ute)?s?(?: call)?|quick call|grab (?:15|fifteen) minutes)\b/i;

const EVENT_OR_LEAD =
  /\b(event|events|av\b|audio|video|lighting|stage plot|stage|venue|ballroom|convention|gala|summit|conference|load[- ]?in|dock|quote|rfp|proposal|lead|production|crew|rental|projector|microphone|streaming|hybrid|power drop|site walk|advance|captions?)\b/i;

export function headerBag(headers: { name?: string; value?: string }[] | undefined): HeaderBag {
  const bag: HeaderBag = {};
  for (const header of headers ?? []) {
    if (!header.name) continue;
    bag[header.name.toLowerCase()] = header.value ?? "";
  }
  return bag;
}

export function isNewsletter(headers: HeaderBag): boolean {
  if (headers["list-unsubscribe"] || headers["list-id"]) return true;
  const precedence = (headers.precedence ?? "").toLowerCase();
  if (/\b(bulk|list|junk)\b/.test(precedence)) return true;
  return false;
}

export function isAutomatedNotice(headers: HeaderBag): boolean {
  if (isAutomatedMailHeaders(headers)) return true;
  if (isAutomatedSender(headers.from ?? "")) return true;
  if (isAutomatedSender(headers["reply-to"] ?? "")) return true;
  return false;
}

export function isAutomatedMailHeaders(headers: HeaderBag): boolean {
  const submitted = (headers["auto-submitted"] ?? "").trim().toLowerCase();
  if (submitted && submitted !== "no") return true;
  if ((headers["x-auto-response-suppress"] ?? "").trim()) return true;
  if ((headers["x-autoreply"] ?? "").trim()) return true;
  if ((headers["x-autorespond"] ?? "").trim()) return true;
  return false;
}

export function emailsFromHeader(value: string): string[] {
  const matches = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  return matches.map((email) => email.toLowerCase());
}

export function isAutomatedSender(value: string): boolean {
  const from = value.toLowerCase();
  if (!from) return false;
  if (from.includes("calendar-notification@google.com")) return true;
  if (from.includes("mailer-daemon") || from.includes("postmaster@")) return true;
  for (const email of emailsFromHeader(value)) {
    const [local, domain] = email.split("@");
    if (!local || !domain) continue;
    if (AUTOMATED_LOCAL_PART.test(local) || /no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply/.test(local)) {
      return true;
    }
    if (CARRIER_OR_RETAIL_DOMAIN.test(domain) || AUTOMATED_ACCOUNT_DOMAIN.test(domain)) return true;
  }
  return false;
}

export function isAutomatedSubject(subject: string): boolean {
  return AUTOMATED_SUBJECT.test(subject);
}

export function isGenericHolidayGreeting(subject: string): boolean {
  return HOLIDAY_GREETING_SUBJECT.test(subject);
}

export function isUpdatesCategory(labelIds: string[] | undefined): boolean {
  return (labelIds ?? []).includes("CATEGORY_UPDATES");
}

export function isColdOutreach(headers: HeaderBag, text: string): boolean {
  for (const name of Object.keys(headers)) {
    if (COLD_PITCH_HEADER.test(name) && headers[name]?.trim()) return true;
  }
  const blob = text.toLowerCase();
  return COLD_PITCH_LANGUAGE.test(blob) && COLD_PITCH_OPT_OUT.test(blob);
}

export function isEventOrLeadEmail(text: string): boolean {
  const cleaned = text.replace(/\bevent\s*ids?:?\s*[\w-]+/gi, " ");
  return EVENT_OR_LEAD.test(cleaned);
}

export function addressedToEric(toHeader: string, ericAddresses: Iterable<string>): boolean {
  const eric = new Set([...ericAddresses].map((email) => email.toLowerCase()));
  return emailsFromHeader(toHeader).some((email) => eric.has(email));
}

/** Fire, police, or sheriff customers. Word boundaries avoid matching unrelated words. */
export function isPublicSafetyCustomer(text: string): boolean {
  const value = text.toLowerCase();
  return (
    /\bfire\s+(department|dept\.?|district|protection|company)\b/.test(value) ||
    /\b(volunteer|township|county|city|village|metro)\s+fire\b/.test(value) ||
    /\bpolice\s+(department|dept\.?)\b/.test(value) ||
    /\bsheriff(\b|'s)\b/.test(value) ||
    /\b(fire|police)\s*&\s*ems\b/.test(value) ||
    /\bems\s+(department|dept\.?|agency)\b/.test(value)
  );
}

export function isQuickBooksDocument(text: string): boolean {
  const value = text.toLowerCase();
  const fromQuickBooks = /quickbooks|intuit\.com|\bintuit\b/.test(value);
  if (!fromQuickBooks) return false;
  return /\b(estimate|invoice|sales receipt)\b/.test(value);
}

/** Skip only emergency-services division estimates and invoices, not event clients. */
export function isEmergencyServicesQuickBooks(text: string): boolean {
  return isQuickBooksDocument(text) && isPublicSafetyCustomer(text);
}

export function looksLikeQuickBooks(text: string): boolean {
  return /quickbooks|intuit\.com|\bintuit\b/i.test(text);
}

export function isEventDivisionQuickBooks(text: string): boolean {
  return looksLikeQuickBooks(text) && !isEmergencyServicesQuickBooks(text);
}

/**
 * Keep a thread when it is a real follow-up for Eric.
 * Automated mail, Updates-tab notices, holiday blasts, and cold pitches drop
 * unless Eric already joined the thread or the mail is event-division QuickBooks.
 */
export function shouldKeepFollowUp(input: FollowUpDecisionInput): boolean {
  const last = input.lastHeaders;
  const blob = `${last.from ?? ""}\n${last["reply-to"] ?? ""}\n${last.to ?? ""}\n${input.subject}\n${input.snippet}`;

  if (input.eventDivisionQuickBooks || isEventDivisionQuickBooks(blob)) return true;
  if (input.ericParticipated) return true;

  if (isUpdatesCategory(input.labelIds)) return false;
  if (isNewsletter(last)) return false;
  if (isAutomatedNotice(last)) return false;
  if (isAutomatedSubject(input.subject) || isAutomatedSubject(last.subject ?? "")) return false;
  if (isGenericHolidayGreeting(input.subject) || isGenericHolidayGreeting(last.subject ?? "")) return false;
  if (isColdOutreach(last, blob)) return false;

  if (isEventOrLeadEmail(blob)) return true;
  if (addressedToEric(last.to ?? "", input.ericAddresses)) return true;
  return false;
}
