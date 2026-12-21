/** Phone and email helpers for parent contacts. Ghana (+233) is the default country. */

export const DEFAULT_COUNTRY_CODE = "233";

/**
 * Turn a local or international number into WhatsApp's format: digits only, with country code.
 * "024 123 4567" → "233241234567", "+233 24…" → "23324…". Returns null if it can't be a phone number.
 */
export function toWhatsAppNumber(raw: string | null | undefined, cc = DEFAULT_COUNTRY_CODE): string | null {
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = cc + d.slice(1);
  else if (d.length <= 9) d = cc + d;
  d = d.replace(/\D/g, "");
  return d.length >= 10 && d.length <= 15 ? d : null;
}

export function isEmail(v: string | null | undefined) {
  return !!v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

/** Problems with the parent contact details, or null if they are fine. */
export function parentContactError(c: { parent_email?: string | null; parent_whatsapp?: string | null }) {
  const email = c.parent_email?.trim();
  const wa = c.parent_whatsapp?.trim();
  if (!email && !wa) return "Add the parent's email or WhatsApp number so results can be sent to them.";
  if (email && !isEmail(email)) return "The parent email address doesn't look right.";
  if (wa && !toWhatsAppNumber(wa)) return "The WhatsApp number doesn't look right. Use e.g. 024 123 4567 or +233 24 123 4567.";
  return null;
}

/** True if Supabase rejected a write because a column the migration adds is missing. */
export function isMissingColumn(err: { message?: string } | null, column: string) {
  return !!err?.message && err.message.includes(column) && /column|schema cache/i.test(err.message);
}
