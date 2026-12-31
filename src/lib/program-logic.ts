/**
 * Your program: the weeks you're following, with a day type (or several, combined)
 * for each day. It starts on a Monday and repeats when it ends unless told not to.
 * Pure helpers; loading and saving are in ./program.
 */
import type { TrainingSession } from './api';
import { addDays, parseISODate, startOfWeek } from './dates';
import { DAY_TYPE_NOTE, type DayType } from './day-types';
import { ACTIVITY_LABELS, type Activity } from './nutrition';

export interface Program {
  name: string;
  /** A Monday. */
  start_date: string;
  weeks: number;
  repeats: boolean;
  /** weeks × 7 entries, Monday first: each the day type ids for that day (empty = nothing set). */
  days: string[][];
  notes: string | null;
  /** Upcoming days have been given the program's day types up to here. */
  applied_through: string | null;
}

export const MAX_PROGRAM_WEEKS = 12;
/** How far ahead upcoming days get the program's day types. */
export const APPLY_AHEAD_DAYS = 6;

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const daysBetween = (from: string, to: string) =>
  Math.round((parseISODate(to).getTime() - parseISODate(from).getTime()) / 86_400_000);

/** A blank program starting the Monday of `date`'s week. */
export function blankProgram(date: string, weeks = 1): Program {
  return {
    name: 'My program',
    start_date: startOfWeek(date),
    weeks,
    repeats: true,
    days: Array.from({ length: weeks * 7 }, () => []),
    notes: null,
    applied_through: null,
  };
}

/** Changes the length, keeping what's set (new weeks copy the last one, so a week repeated is quick). */
export function resizeProgram(p: Program, weeks: number): Program {
  const n = Math.max(1, Math.min(MAX_PROGRAM_WEEKS, weeks));
  const days = p.days.slice(0, n * 7);
  while (days.length < n * 7) days.push([...(days[days.length - 7] ?? [])]);
  return { ...p, weeks: n, days };
}

export interface ProgramDay {
  /** 1-based week of the program (within the current cycle when it repeats). */
  week: number;
  /** 0 = Monday. */
  weekday: number;
  /** Index into `days`. */
  index: number;
  /** Which time round (1 = first). */
  cycle: number;
  ids: string[];
}

/** What the program says for `date`, or null before it starts or after it ends (when it doesn't repeat). */
export function programDayFor(p: Program, date: string): ProgramDay | null {
  const n = daysBetween(p.start_date, date);
  if (n < 0 || p.weeks < 1) return null;
  const weekIdx = Math.floor(n / 7);
  if (weekIdx >= p.weeks && !p.repeats) return null;
  const w = weekIdx % p.weeks;
  const weekday = n % 7;
  const index = w * 7 + weekday;
  return { week: w + 1, weekday, index, cycle: Math.floor(weekIdx / p.weeks) + 1, ids: p.days[index] ?? [] };
}

export const sameIds = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  (a ?? []).join() === (b ?? []).join();

/**
 * Upcoming days to give the program's day types: from today (or the day after the last one
 * applied) up to `APPLY_AHEAD_DAYS` ahead, where the program sets something and the day has
 * no day type yet. Days already applied aren't touched again, so a day you cleared stays clear.
 */
export function datesToApply(p: Program, assignments: Record<string, string[]>, today: string): { date: string; ids: string[] }[] {
  const out: { date: string; ids: string[] }[] = [];
  const last = addDays(today, APPLY_AHEAD_DAYS);
  let d = today;
  if (p.start_date > d) d = p.start_date;
  if (p.applied_through && p.applied_through >= d) d = addDays(p.applied_through, 1);
  for (; d <= last; d = addDays(d, 1)) {
    const pd = programDayFor(p, d);
    if (pd && pd.ids.length && !(assignments[d]?.length)) out.push({ date: d, ids: pd.ids });
  }
  return out;
}

/**
 * After editing the program: upcoming days it already set (today to `applied_through`) that
 * still follow the old program move to the new one. Days you changed yourself are left alone.
 */
export function datesToReapply(
  old: Program,
  next: Program,
  assignments: Record<string, string[]>,
  today: string,
): { date: string; ids: string[] }[] {
  const out: { date: string; ids: string[] }[] = [];
  if (!old.applied_through) return out;
  for (let d = today; d <= old.applied_through; d = addDays(d, 1)) {
    const was = programDayFor(old, d)?.ids ?? [];
    const now = programDayFor(next, d)?.ids ?? [];
    if (!was.length || sameIds(was, now)) continue;
    if (sameIds(assignments[d], was)) out.push({ date: d, ids: now });
  }
  return out;
}

// ───────────── the day against the program ─────────────

export interface Adjustment {
  kind: 'switched' | 'off-program' | 'training' | 'todo' | 'balance' | 'result';
  text: string;
  /** kcal it changes the day's target by, when it does. */
  kcal?: number;
}

const activityLabel = (a: string) => ACTIVITY_LABELS[a as Activity] ?? a;
const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(Math.round(n)).toLocaleString()}`;

function countBy(list: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of list) m.set(a, (m.get(a) ?? 0) + 1);
  return m;
}

/** "Padel", "Padel and Run", "Padel, Run and Swim". */
function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * How a day differs from the program and what that does to the target: a different day type,
 * training added or missed, the week balance, and (once the day's done) how it went.
 */
export function programAdjustments(args: {
  /** The program's day for the date, combined. */
  planned: DayType | undefined;
  /** The day types the date actually follows, combined. */
  assigned: DayType | undefined;
  /** Training sessions on the date. */
  sessions: Pick<TrainingSession, 'activity' | 'notes' | 'actual_kcal'>[];
  /** Training kcal the day's target moved by for training different from its day type. */
  trainingDelta: number;
  /** kcal the week balance added (+) or took off (−). */
  balance: number;
  eaten: number;
  target: number;
  logged: boolean;
  /** Past, or closed. */
  finished: boolean;
  /** The date is today. */
  isToday: boolean;
  diaryOnly: boolean;
}): Adjustment[] {
  const { planned, assigned, sessions } = args;
  const out: Adjustment[] = [];

  if (planned && !assigned) {
    out.push({ kind: 'off-program', text: `Not following the program (${planned.name})` });
  } else if (planned && assigned && planned.name !== assigned.name) {
    out.push({ kind: 'switched', text: `${assigned.name} instead of ${planned.name}`, kcal: assigned.kcal - planned.kcal });
  }

  if (assigned) {
    const want = countBy(assigned.sessions.map((s) => s.activity));
    const have = countBy(sessions.map((s) => s.activity));
    const extra = [...have].filter(([a, n]) => n > (want.get(a) ?? 0)).map(([a]) => activityLabel(a));
    const missing = [...want].filter(([a, n]) => n > (have.get(a) ?? 0)).map(([a]) => activityLabel(a));
    const d = Math.round(args.trainingDelta);
    if (Math.abs(d) >= 1) {
      const why =
        d > 0
          ? extra.length
            ? `${listNames(extra)} added`
            : 'more training than planned'
          : missing.length
            ? `${listNames(missing)} dropped`
            : 'less training than planned';
      out.push({ kind: 'training', text: `${signed(d)} kcal: ${why}`, kcal: d });
    } else if (missing.length) {
      out.push({ kind: 'training', text: `${listNames(missing)} dropped` });
    }
    // Sessions the day type planned that haven't been confirmed as done.
    const open = sessions
      .filter((s) => s.notes === DAY_TYPE_NOTE && s.actual_kcal == null && !(s as { missed?: boolean }).missed)
      .map((s) => activityLabel(s.activity));
    if (open.length && !args.finished) {
      out.push({ kind: 'todo', text: `${listNames(open)} still to do${args.isToday ? ' today' : ''}` });
    } else if (open.length) {
      out.push({ kind: 'todo', text: `${listNames(open)} not confirmed: mark it done, or as didn’t happen, so the target’s right` });
    }
  }

  if (Math.abs(args.balance) >= 1) {
    out.push({
      kind: 'balance',
      text: args.balance < 0 ? `${signed(args.balance)} kcal to balance the week` : `${signed(args.balance)} kcal back from earlier in the week`,
      kcal: Math.round(args.balance),
    });
  }

  if (args.finished && !args.diaryOnly) {
    if (!args.logged) out.push({ kind: 'result', text: 'Nothing logged' });
    else {
      const diff = Math.round(args.eaten - args.target);
      out.push({
        kind: 'result',
        text: `Ate ${Math.round(args.eaten).toLocaleString()} of ${Math.round(args.target).toLocaleString()} kcal${Math.abs(diff) >= 1 ? ` (${signed(diff)})` : ''}`,
      });
    }
  }
  return out;
}

// ───────────── reminders to finish a day ─────────────

/**
 * The most recent day before today still open (not closed or dismissed; a diary-only day
 * still needs closing once it's filled in),
 * looking back at most `lookback` days and not before `since`; plus how many others are open.
 */
export function openDays(args: {
  today: string;
  closed: ReadonlySet<string>;
  dismissed: ReadonlySet<string>;
  /** Don't remind about days before this (e.g. before the feature or the account existed). */
  since: string;
  lookback?: number;
}): { latest: string | null; others: number } {
  const open: string[] = [];
  for (let i = 1; i <= (args.lookback ?? 7); i++) {
    const d = addDays(args.today, -i);
    if (d < args.since) break;
    if (!args.closed.has(d) && !args.dismissed.has(d)) open.push(d);
  }
  return { latest: open[0] ?? null, others: Math.max(0, open.length - 1) };
}
