// Pure parts of coach access: invite codes and request checks.

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

/** A 10-character invite code, e.g. "K7QM-3XPA-WN" without the dashes (31^10 possibilities). */
export function newCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(10);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Codes are typed or pasted: ignore case, spaces and dashes. */
export function cleanCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const c = input.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{8,32}$/.test(c) ? c : null;
}

export function validEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const e = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null;
}

export const MIN_PASSWORD = 8;

export interface Invite {
  code: string;
  owner_id: string;
  expires_at: string;
  used_by: string | null;
}

/** Why an invite can't be used, or null if it can. */
export function inviteProblem(invite: Invite | null, now = new Date()): string | null {
  if (!invite) return 'That invite link isn’t valid. Ask for a new one.';
  if (invite.used_by) return 'That invite link has already been used. Ask for a new one.';
  if (new Date(invite.expires_at) <= now) return 'That invite link has expired. Ask for a new one.';
  return null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** A view request's dates: at most ~6 weeks back for the burn estimate, plus the viewed week. */
export function viewRange(from: unknown, to: unknown): { from: string; to: string } | null {
  if (typeof from !== 'string' || typeof to !== 'string' || !ISO.test(from) || !ISO.test(to) || from > to) return null;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days <= 120 ? { from, to } : null;
}
