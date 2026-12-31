/**
 * Loads everything the Journey tab draws: up to a year back, and as far ahead as your training
 * plan (or four weeks of program). The shape of the road is worked out in journey-logic.
 */
import { listAssignments, listDayTypes } from './day-types';
import { addDaysISO, buildJourney, type JourneyInput, type Mood, type Verdict } from './journey-logic';
import type { Activity, Intensity } from './nutrition';
import { getProgram, programIdsFor } from './program';
import { supabase } from './supabase';
import { getActivePlan, listPlanSessions } from './training-plan';
import { activityName } from './whoop';

const BACK_DAYS = 365;
const AHEAD_DAYS = 28;

/** All rows of a query, a thousand at a time (the API's page size). */
async function all<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < 10; page++) {
    const r = await query(page * 1000, page * 1000 + 999);
    if (r.error) throw new Error(r.error.message);
    const rows = (r.data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

const mood = (v: unknown): Mood | null => (v === 'on' || v === 'mostly' || v === 'off' ? v : null);

export async function loadJourney(today: string) {
  const from = addDaysISO(today, -BACK_DAYS);
  const ahead = addDaysISO(today, AHEAD_DAYS);
  const [weighIns, sessions, workouts, checkins, reviews, food, targets, closed, plan, program, dayTypes] = await Promise.all([
    all<{ date: string; weight_kg: number }>((a, b) => supabase.from('weigh_ins').select('date,weight_kg').gte('date', from).order('date').range(a, b)),
    all<{ id: string; date: string; activity: Activity; whoop_activity: string | null; duration_min: number; actual_duration_min: number | null; intensity: Intensity }>(
      (a, b) =>
        supabase
          .from('training_sessions')
          .select('id,date,activity,whoop_activity,duration_min,actual_duration_min,intensity')
          .gte('date', from)
          .lte('date', today)
          .order('date')
          .range(a, b),
    ),
    all<{ session_id: string | null; title: string }>((a, b) =>
      supabase.from('workouts').select('session_id,title').gte('date', from).not('session_id', 'is', null).range(a, b),
    ).catch(() => []),
    // Effort arrived with the Journey; before its migration, read eating alone.
    all<{ date: string; eating: string | null; effort?: string | null }>((a, b) =>
      supabase.from('day_checkins').select('date,eating,effort').gte('date', from).range(a, b),
    ).catch(() =>
      all<{ date: string; eating: string | null; effort?: string | null }>((a, b) => supabase.from('day_checkins').select('date,eating').gte('date', from).range(a, b)).catch(() => []),
    ),
    all<{ date: string; verdict: Verdict; coach_name: string | null; comment: string | null }>((a, b) =>
      supabase.from('day_reviews').select('date,verdict,coach_name,comment').gte('date', from).order('updated_at').range(a, b),
    ).catch(() => []),
    all<{ date: string; kcal: number }>((a, b) => supabase.from('food_entries').select('date,kcal').gte('date', from).lte('date', today).range(a, b)),
    all<{ date: string; kcal: number }>((a, b) => supabase.from('day_targets').select('date,kcal').gte('date', from).lte('date', today).range(a, b)).catch(() => []),
    all<{ date: string }>((a, b) => supabase.from('closed_days').select('date').gte('date', from).range(a, b)).catch(() => []),
    getActivePlan(),
    getProgram(),
    listDayTypes().catch(() => []),
  ]);

  const planSessions = plan ? await listPlanSessions(plan.id).catch(() => []) : [];
  const assignments = await listAssignments(from, ahead);
  const names = new Map(dayTypes.map((d) => [d.id, d.name]));
  const dayTypeNames: Record<string, string[]> = {};
  for (const [date, ids] of Object.entries(assignments)) dayTypeNames[date] = ids.map((id) => names.get(id)).filter((n): n is string => !!n);
  // Days ahead the program covers but hasn't filled in yet.
  for (let d = addDaysISO(today, 1); d <= ahead; d = addDaysISO(d, 1)) {
    if (dayTypeNames[d]?.length) continue;
    const ids = programIdsFor(program, d);
    if (ids.length) dayTypeNames[d] = ids.map((id) => names.get(id)).filter((n): n is string => !!n);
  }

  const titles = new Map(workouts.map((w) => [w.session_id, w.title]));
  const eaten: Record<string, number> = {};
  for (const f of food) eaten[f.date] = (eaten[f.date] ?? 0) + f.kcal;

  const input: JourneyInput = {
    today,
    aheadDays: AHEAD_DAYS,
    weighIns: weighIns.map((w) => ({ date: w.date, weight: Number(w.weight_kg) })),
    training: sessions.map((s) => ({
      date: s.date,
      label: titles.get(s.id) ?? activityName(s.whoop_activity, s.activity),
      minutes: Number(s.actual_duration_min ?? s.duration_min),
      intensity: s.intensity,
    })),
    checkins: checkins.map((c) => ({ date: c.date, food: mood(c.eating), effort: mood(c.effort) })),
    reviews: reviews.map((r) => ({ date: r.date, verdict: r.verdict, coach: r.coach_name, comment: r.comment })),
    eaten,
    targets: Object.fromEntries(targets.map((t) => [t.date, t.kcal])),
    closed: closed.map((c) => c.date),
    dayTypes: dayTypeNames,
    plan: plan
      ? {
          name: plan.name,
          start_date: plan.start_date,
          weeks: plan.weeks,
          phases: Array.isArray(plan.phases) ? plan.phases : [],
          sessions: planSessions.map((s) => ({ date: s.date, id: s.id, label: s.title, minutes: s.duration_min, intensity: s.intensity, status: s.status })),
        }
      : null,
  };
  return { input, items: buildJourney(input) };
}

/** Rate your own food and effort for a day (no one is notified). */
export async function rateDay(userId: string, date: string, rating: { food?: Mood | null; effort?: Mood | null }): Promise<void> {
  const row: Record<string, unknown> = { user_id: userId, date, updated_at: new Date().toISOString() };
  if (rating.food !== undefined) row.eating = rating.food;
  if (rating.effort !== undefined) row.effort = rating.effort;
  const r = await supabase.from('day_checkins').upsert(row, { onConflict: 'user_id,date' });
  if (r.error) throw new Error(/effort/.test(r.error.message) ? 'Rating effort needs the latest update. Try again in a few minutes.' : r.error.message);
}

/** The last road loaded, so a day opened from it shows at once. */
let last: Awaited<ReturnType<typeof loadJourney>> | null = null;
export const rememberJourney = (j: typeof last) => {
  last = j;
};
export const lastJourney = () => last;
