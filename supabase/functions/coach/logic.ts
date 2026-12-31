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

/**
 * A "share from" date as sent by the app: 'YYYY-MM-DD', or null for everything. It can be a later
 * day (they see nothing until then), up to a year ahead.
 */
export function shareFrom(input: unknown, today = new Date().toISOString().slice(0, 10)): string | null | undefined {
  if (input == null || input === '') return null;
  if (typeof input !== 'string' || !ISO.test(input) || Number.isNaN(Date.parse(input))) return undefined;
  const latest = new Date(Date.parse(today) + 366 * 86_400_000).toISOString().slice(0, 10);
  return input > latest ? latest : input;
}

/** The dates a viewer may read: the request's range, starting no earlier than the owner shares from. */
export function visibleRange(range: { from: string; to: string }, visibleFrom: string | null): { from: string; to: string } {
  return visibleFrom && visibleFrom > range.from ? { from: visibleFrom, to: range.to } : range;
}

/** A coach's verdict on a day, as shown in the app and the notification. */
export const VERDICTS = { great: 'Great day', good: 'On track', mixed: 'Mixed day', off: 'Off track' } as const;
export type Verdict = keyof typeof VERDICTS;

/** A day review as sent by the app, checked: null if it isn't valid. */
/** A review of a day: a verdict, a comment, or both. */
export const MET = { yes: 'Met expectations', partly: 'Partly met expectations', no: 'Didn’t meet expectations' } as const;
export type Met = keyof typeof MET;

export function reviewInput(
  body: Record<string, unknown>,
): { clientId: string; date: string; verdict: Verdict | null; comment: string | null; met: Met | null } | null {
  const { clientId, date } = body;
  const verdict = body.verdict ?? null;
  const met = body.met ?? null;
  if (met !== null && (typeof met !== 'string' || !(met in MET))) return null;
  if (typeof clientId !== 'string' || !clientId) return null;
  if (typeof date !== 'string' || !ISO.test(date) || Number.isNaN(Date.parse(date))) return null;
  if (verdict !== null && (typeof verdict !== 'string' || !(verdict in VERDICTS))) return null;
  const raw = typeof body.comment === 'string' ? body.comment.trim() : '';
  if (raw.length > 1000) return null;
  if (!verdict && !raw && !met) return null;
  return { clientId, date, verdict: (verdict as Verdict | null) ?? null, comment: raw || null, met: (met as Met | null) ?? null };
}

/** "Thu 24 Dec", for the notification. */
export function shortDay(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export type Cadence = 'daily' | 'days' | 'weekly';
export interface ChecklistItem {
  id: string;
  title: string;
  cadence: Cadence;
  /** For "days": how many days a week (2–6). */
  days?: number;
}

/** A coach's expectations and checklist as sent by the app, checked: null if it isn't valid. */
/** A checklist's From or To date: a 'YYYY-MM-DD' day, null for no limit, or undefined if not sent (left as it was). */
function dayOrNull(v: unknown): string | null | undefined | false {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : false;
}

export function checklistInput(
  body: Record<string, unknown>,
): { clientId: string; expectations: string | null; items: ChecklistItem[]; startsOn?: string | null; endsOn?: string | null } | null {
  const { clientId } = body;
  if (typeof clientId !== 'string' || !clientId) return null;
  const text = typeof body.expectations === 'string' ? body.expectations.trim() : '';
  if (text.length > 2000) return null;
  if (!Array.isArray(body.items) || body.items.length > 20) return null;
  const items: ChecklistItem[] = [];
  const ids = new Set<string>();
  for (const raw of body.items as unknown[]) {
    if (!raw || typeof raw !== 'object') return null;
    const { id, title, days } = raw as Record<string, unknown>;
    let { cadence } = raw as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id) || ids.has(id)) return null;
    if (cadence !== 'daily' && cadence !== 'weekly' && cadence !== 'days') return null;
    // A number of days a week: 1 is once a week and 7 every day.
    let n: number | undefined;
    if (cadence === 'days') {
      if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 7) return null;
      if (days === 1) cadence = 'weekly';
      else if (days === 7) cadence = 'daily';
      else n = days;
    }
    const t = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ') : '';
    if (!t) continue; // an empty row is dropped
    if (t.length > 120) return null;
    ids.add(id);
    items.push(n ? { id, title: t, cadence: 'days', days: n } : { id, title: t, cadence: cadence as Cadence });
  }
  const startsOn = dayOrNull(body.startsOn);
  const endsOn = dayOrNull(body.endsOn);
  if (startsOn === false || endsOn === false) return null;
  if (startsOn && endsOn && endsOn < startsOn) return null;
  // Older apps don't send dates: leave them as they were.
  const dates = startsOn === undefined && endsOn === undefined ? {} : { startsOn: startsOn ?? null, endsOn: endsOn ?? null };
  return { clientId, expectations: text || null, items, ...dates };
}

/** A simple check-in in a line: "Eating on plan · Trained (2 sessions)" or "… · Rest day". */
export function checkinSummary(eating: string | null, rest: boolean, sessions: number, trainingNote: string | null): string {
  const food = eating === 'on' ? 'Eating on plan' : eating === 'mostly' ? 'Eating mostly on plan' : eating === 'off' ? 'Eating off plan' : null;
  const training = rest
    ? 'Rest day'
    : sessions > 1
      ? `Trained (${sessions} sessions)`
      : sessions === 1 || trainingNote
        ? 'Trained'
        : null;
  return [food, training].filter(Boolean).join(' · ') || 'Checked in';
}
