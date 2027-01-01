/**
 * Loads everything the Journey road draws: up to a year back, and as far ahead as the training
 * plan (or four weeks of program). Your own journey reads the tables directly; a coach's view of
 * a client comes through the coach function (only what the client shares, from their share-from
 * date). Both arrive as the same rows, turned into the road by journey-logic.
 */
import { checklistByDay, type ChecklistTick } from './checklist-logic';
import { call, checklistsFor } from './coach';
import { listAssignments, listDayTypes } from './day-types';
import { addDaysISO, buildJourney, type JourneyInput, type JourneyItem, type Mood } from './journey-logic';
import { AHEAD_DAYS, BACK_DAYS, rowsToInput, type JourneyRows } from './journey-rows';
import { getProgram } from './program';
import { formatDay } from './dates';
import { supabase } from './supabase';
import { getActivePlan, listPlanSessions } from './training-plan';
import { loadNicknames, nicknameOf } from './nicknames';

export { AHEAD_DAYS, BACK_DAYS, rowsToInput, type JourneyRows } from './journey-rows';

export interface Journey {
  input: JourneyInput;
  items: JourneyItem[];
  /** For a coach: the date the client shares from (nothing earlier is shown). */
  visibleFrom?: string | null;
}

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

/** Someone's checklist progress by day since `from` (empty if they have no checklist, or on error). */
async function checklistDays(ownerId: string, from: string, today: string) {
  if (!ownerId) return {};
  try {
    const [lists, ticks] = await Promise.all([
      checklistsFor(ownerId),
      all<ChecklistTick>((a, b) => supabase.from('checklist_ticks').select('coach_id,item_id,period').eq('owner_id', ownerId).gte('period', from).range(a, b)),
    ]);
    return checklistByDay(lists, ticks, today);
  } catch {
    return {};
  }
}

/** Your own journey. */
export async function loadJourney(today: string): Promise<Journey> {
  const from = addDaysISO(today, -BACK_DAYS);
  const ahead = addDaysISO(today, AHEAD_DAYS);
  const me = (await supabase.auth.getSession()).data.session?.user.id ?? '';
  const [weighIns, sessions, workouts, checkins, reviews, food, targets, closed, plan, program, dayTypes, assignments, messages] = await Promise.all([
    all<JourneyRows['weighIns'][number]>((a, b) => supabase.from('weigh_ins').select('date,weight_kg,official').gte('date', from).order('date').range(a, b)),
    all<JourneyRows['sessions'][number]>((a, b) =>
      supabase
        .from('training_sessions')
        .select('id,date,activity,whoop_activity,duration_min,actual_duration_min,intensity,missed')
        .gte('date', from)
        .lte('date', today)
        .order('date')
        .range(a, b),
    ),
    all<JourneyRows['workouts'][number]>((a, b) => supabase.from('workouts').select('session_id,title').gte('date', from).not('session_id', 'is', null).range(a, b)).catch(() => []),
    // Effort arrived with the Journey; before its migration, read eating alone.
    all<JourneyRows['checkins'][number]>((a, b) => supabase.from('day_checkins').select('date,eating,effort').gte('date', from).range(a, b)).catch(() =>
      all<JourneyRows['checkins'][number]>((a, b) => supabase.from('day_checkins').select('date,eating').gte('date', from).range(a, b)).catch(() => []),
    ),
    all<JourneyRows['reviews'][number]>((a, b) =>
      supabase.from('day_reviews').select('date,verdict,coach_name,comment,coach_id,met').gte('date', from).order('updated_at').range(a, b),
    ).catch(() => []),
    all<{ date: string; kcal: number }>((a, b) => supabase.from('food_entries').select('date,kcal').gte('date', from).lte('date', today).range(a, b)),
    all<JourneyRows['targets'][number]>((a, b) => supabase.from('day_targets').select('date,kcal').gte('date', from).lte('date', today).range(a, b)).catch(() => []),
    all<JourneyRows['closed'][number]>((a, b) => supabase.from('closed_days').select('date').gte('date', from).range(a, b)).catch(() => []),
    getActivePlan(),
    getProgram(),
    listDayTypes().catch(() => []),
    listAssignments(from, ahead),
    // Messages with your coaches about a day (replies to their comments, and theirs back).
    all<NonNullable<JourneyRows['messages']>[number]>((a, b) =>
      supabase
        .from('coach_messages')
        .select('coach_id,sender,body,context,created_at')
        .eq('owner_id', me)
        .eq('context->>type', 'day')
        .gte('context->>date', from)
        .order('created_at')
        .range(a, b),
    ).catch(() => []),
  ]);
  const planSessions = plan ? await listPlanSessions(plan.id).catch(() => []) : [];
  const eaten: Record<string, number> = {};
  for (const f of food) eaten[f.date] = (eaten[f.date] ?? 0) + f.kcal;
  // Your own names for your coaches (see nicknames).
  await loadNicknames();
  const named = reviews.map((r) => ({ ...r, coach_name: nicknameOf(r.coach_id) ?? r.coach_name }));
  const input = rowsToInput(
    { weighIns, sessions, workouts, checkins, reviews: named, eaten, targets, closed, plan, planSessions, program, dayTypes, assignments, messages },
    today,
  );
  input.checklist = await checklistDays(me, from, today);
  return { input, items: buildJourney(input) };
}

/** A client's journey, for their coach: what they share, from the date they share from. */
export async function loadClientJourney(clientId: string, today: string, clientName = 'Client'): Promise<Journey> {
  const r = await call<JourneyRows & { visibleFrom: string | null }>({ action: 'journey', clientId, today });
  const input = rowsToInput(r, today, r.visibleFrom, { as: 'coach', clientName });
  // Your checklist for them and their ticks (you can read both directly).
  const from = r.visibleFrom && r.visibleFrom > addDaysISO(today, -BACK_DAYS) ? r.visibleFrom : addDaysISO(today, -BACK_DAYS);
  input.checklist = await checklistDays(clientId, from, today);
  return { input, items: buildJourney(input), visibleFrom: r.visibleFrom };
}

/** Rate your own food and effort for a day (no one is notified). */
export async function rateDay(userId: string, date: string, rating: { food?: Mood | null; effort?: Mood | null }): Promise<void> {
  const row: Record<string, unknown> = { user_id: userId, date, updated_at: new Date().toISOString() };
  if (rating.food !== undefined) row.eating = rating.food;
  if (rating.effort !== undefined) row.effort = rating.effort;
  const r = await supabase.from('day_checkins').upsert(row, { onConflict: 'user_id,date' });
  if (r.error) throw new Error(/effort/.test(r.error.message) ? 'Rating effort needs the latest update. Try again in a few minutes.' : r.error.message);
}

/** The last road of your own that was loaded, so a day opened from it shows at once. */
let last: Journey | null = null;
export const rememberJourney = (j: Journey | null) => {
  last = j;
};
export const lastJourney = () => last;

/** Opens the conversation with your coach about a day (from your Journey). */
export const replyParams = (coach: { id: string; name: string }, date: string, me: string) => ({
  other: coach.id,
  name: coach.name,
  ctx: JSON.stringify({ type: 'day', date, label: formatDay(date) }),
  about: me,
});
