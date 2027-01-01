/**
 * The raw rows a journey is drawn from (read from the tables for your own, or sent by the coach
 * function for a client), and how they become the road's input. No database here: tested alone.
 */
import { addDaysISO, type JourneyInput, type Mood, type Verdict } from './journey-logic';
import type { Activity, Intensity } from './nutrition';
import { programDayFor, type Program } from './program-logic';
import { activityName } from './whoop';

export const BACK_DAYS = 365;
export const AHEAD_DAYS = 28;

/** The raw material of a journey, as read from the tables (or sent by the coach function). */
export interface JourneyRows {
  weighIns: { date: string; weight_kg: number; official?: boolean }[];
  sessions: {
    id: string;
    date: string;
    activity: Activity;
    whoop_activity: string | null;
    duration_min: number;
    actual_duration_min: number | null;
    intensity: Intensity;
    missed?: boolean;
  }[];
  workouts: { session_id: string | null; title: string }[];
  checkins: { date: string; eating: string | null; effort?: string | null }[];
  reviews: { date: string; verdict: Verdict | null; coach_name: string | null; comment: string | null; coach_id?: string; met?: 'yes' | 'partly' | 'no' | null }[];
  /** Messages between the person and a coach about a day (context type "day"). */
  messages?: { coach_id: string; sender: 'coach' | 'client'; body: string; context: { type?: string; date?: string } | null; created_at: string }[];
  /** Calories eaten per day. */
  eaten: Record<string, number>;
  targets: { date: string; kcal: number }[];
  closed: { date: string }[];
  plan: { name: string; start_date: string; weeks: number; phases: unknown } | null;
  planSessions: { id: string; date: string; title: string; duration_min: number; intensity: Intensity; status: 'planned' | 'done' | 'skipped' | 'swapped' }[];
  program: Program | null;
  dayTypes: { id: string; name: string }[];
  /** date → day type ids, in the order picked. */
  assignments: Record<string, string[]>;
}

const mood = (v: unknown): Mood | null => (v === 'on' || v === 'mostly' || v === 'off' ? v : null);

/** Program days (a week of day type ids each, Monday first), however they were stored. */
function programDays(p: Program): Program {
  const days = Array.isArray(p.days) ? p.days.map((d) => (Array.isArray(d) ? d.filter((x) => typeof x === 'string') : [])) : [];
  while (days.length < p.weeks * 7) days.push([]);
  return { ...p, days: days.slice(0, p.weeks * 7) };
}

/**
 * `viewer`: whose road it is from the reader's side: the person's own ("client"), or a coach's view
 * of it (with `clientName` for the person's messages).
 */
export function rowsToInput(
  rows: JourneyRows,
  today: string,
  visibleFrom: string | null = null,
  viewer: { as: 'client' } | { as: 'coach'; clientName: string } = { as: 'client' },
): JourneyInput {
  const coachNames = new Map(rows.reviews.filter((r) => r.coach_id && r.coach_name).map((r) => [r.coach_id!, r.coach_name!]));
  const messages = (rows.messages ?? [])
    .filter((m) => m.context?.type === 'day' && typeof m.context.date === 'string' && (!visibleFrom || m.context.date >= visibleFrom))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((m) => {
      const mine = viewer.as === 'client' ? m.sender === 'client' : m.sender === 'coach';
      const who = viewer.as === 'coach' ? viewer.clientName : (coachNames.get(m.coach_id) ?? 'Your coach');
      return { date: m.context!.date!, mine, who, text: m.body, coachId: m.coach_id };
    });
  const ahead = addDaysISO(today, AHEAD_DAYS);
  const names = new Map(rows.dayTypes.map((d) => [d.id, d.name]));
  const named = (ids: string[]) => ids.map((id) => names.get(id)).filter((n): n is string => !!n);
  const dayTypeNames: Record<string, string[]> = {};
  for (const [date, ids] of Object.entries(rows.assignments)) dayTypeNames[date] = named(ids);
  // Days ahead the program covers but hasn't filled in yet.
  const program = rows.program ? programDays(rows.program) : null;
  for (let d = addDaysISO(today, 1); program && d <= ahead; d = addDaysISO(d, 1)) {
    if (dayTypeNames[d]?.length || (visibleFrom && d < visibleFrom)) continue;
    const ids = programDayFor(program, d)?.ids ?? [];
    if (ids.length) dayTypeNames[d] = named(ids);
  }
  const titles = new Map(rows.workouts.map((w) => [w.session_id, w.title]));
  return {
    today,
    aheadDays: AHEAD_DAYS,
    weighIns: rows.weighIns.map((w) => ({ date: w.date, weight: Number(w.weight_kg), official: w.official !== false })),
    training: rows.sessions
      .filter((s) => s.date <= today)
      .map((s) => ({
        date: s.date,
        label: titles.get(s.id) ?? activityName(s.whoop_activity, s.activity),
        minutes: Number(s.actual_duration_min ?? s.duration_min),
        intensity: s.intensity,
        ...(s.missed ? { missed: true } : {}),
      })),
    checkins: rows.checkins.map((c) => ({ date: c.date, food: mood(c.eating), effort: mood(c.effort) })),
    reviews: rows.reviews.map((r) => ({
      date: r.date,
      verdict: r.verdict,
      coach: r.coach_name,
      comment: r.comment,
      ...(r.coach_id ? { coachId: r.coach_id } : {}),
      ...(r.met === 'yes' || r.met === 'partly' || r.met === 'no' ? { met: r.met } : {}),
    })),
    messages,
    eaten: rows.eaten,
    targets: Object.fromEntries(rows.targets.map((t) => [t.date, t.kcal])),
    closed: rows.closed.map((c) => c.date),
    dayTypes: dayTypeNames,
    plan: rows.plan
      ? {
          name: rows.plan.name,
          start_date: rows.plan.start_date,
          weeks: rows.plan.weeks,
          phases: Array.isArray(rows.plan.phases) ? (rows.plan.phases as { name: string; weeks: number; focus?: string }[]) : [],
          sessions: rows.planSessions.map((s) => ({ date: s.date, id: s.id, label: s.title, minutes: Number(s.duration_min), intensity: s.intensity, status: s.status })),
        }
      : null,
  };
}

