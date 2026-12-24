/** Returns the storage format `+998XXXXXXXXX`, or null if `raw` is not an Uzbek number. */
export function normalizePhone(raw: string): string | null {
  // Anything but digits, spaces and + - ( ) . means this is not just a phone number.
  if (/[^\d\p{Zs}+\-().]/u.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  // A leading + announces a country code, so the local 9-digit form is not allowed after it.
  if (digits.length === 9 && !/^\D*\+/.test(raw)) return `+998${digits}`;
  if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`;
  return null;
}

/** `+998901234567` -> `+998 90 123 45 67`; anything else is returned unchanged. */
export function formatPhone(p: string): string {
  return p.replace(/^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/, '+998 $1 $2 $3 $4');
}
