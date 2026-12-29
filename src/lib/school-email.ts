export const SCHOOL_EMAIL_DOMAIN = "dewarsschool.com";

const TITLES = new Set(["mr", "mrs", "ms", "miss", "madam", "dr", "rev", "prof", "sir", "hon", "fr", "sr"]);

/** "Mathias Aveey" → "m.aveey"; "Mrs. Akosua Grace Mensah-Boateng" → "a.mensahboateng" (first initial, surname). */
export function schoolEmailLocal(fullName: string): string {
  const parts = fullName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/\s+/)
    .map((p) => p.replace(/[^a-z]/g, ""))
    .filter(Boolean);
  while (parts.length > 1 && TITLES.has(parts[0])) parts.shift();
  if (parts.length === 0) return "";
  return parts.length === 1 ? parts[0] : `${parts[0][0]}.${parts[parts.length - 1]}`;
}

/** The login for a staff member; n > 1 adds a number when the name is already taken. */
export function schoolEmail(fullName: string, n = 1): string {
  const local = schoolEmailLocal(fullName);
  if (!local) return "";
  return `${local}${n > 1 ? n : ""}@${SCHOOL_EMAIL_DOMAIN}`;
}
