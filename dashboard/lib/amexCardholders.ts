/** Last 4 digits of each company Amex, mapped to the person who holds that card. */
export const AMEX_CARDHOLDERS: Record<string, { name: string; division: string }> = {
  "2002": { name: "Eric Fetcho", division: "AV" },
  "2093": { name: "Nathan Ochoa", division: "AV" },
  "1012": { name: "Loren Barile", division: "Emergency" },
  "1103": { name: "Roby", division: "Emergency" },
  "1038": { name: "Josiah Clark", division: "Graphics" },
  "1061": { name: "Jason Lillo", division: "AV" },
  "1046": { name: "Clifford Sprague", division: "Emergency" },
  "2078": { name: "John Dajnowski", division: "AV" },
  "2028": { name: "John Nix", division: "AV" },
};

const LAST4_PATTERNS: RegExp[] = [
  /additional\s+card\s+ending\s+(\d{4,8})/i,
  /(?<!account\s)card\s+ending\s+(\d{4,8})/i,
  /\(card\s+(\d{4,8})\)/i,
  /\bcard\s+#?(\d{4,8})\b/i,
  /cardholder:\s*[^;\n]*?\((\d{4,8})\)/i,
  /\bamex\s+\*{0,2}(\d{4,8})\b/i,
  /\*{2}(\d{4})\b/,
  /account\s+ending:?\s+(\d{4,8})/i,
];

export function lastFourDigits(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return digits.slice(-4);
}

/**
 * Pull the spending card's last 4 from stored charge text or an Amex alert.
 * Additional-card endings win over the primary Account Ending on the same email.
 */
export function extractAmexLast4(text: string): string | null {
  const source = text.replace(/\s+/g, " ").trim();
  if (!source) return null;
  for (const pattern of LAST4_PATTERNS) {
    const match = source.match(pattern);
    const last4 = match?.[1] ? lastFourDigits(match[1]) : null;
    if (last4) return last4;
  }
  return null;
}

export function amexCardholderLabel(last4: string | null | undefined): string | null {
  if (!last4) return null;
  const holder = AMEX_CARDHOLDERS[last4];
  if (!holder) return `Card ••${last4} (unknown holder)`;
  return `Card: ${holder.name} (${holder.division}) ••${last4}`;
}

export function amexCardLabelFromText(text: string): string | null {
  return amexCardholderLabel(extractAmexLast4(text));
}
