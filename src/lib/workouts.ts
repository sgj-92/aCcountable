/** The training log in Supabase: workouts, their exercises and sets, history and demos. */
import { FunctionsHttpError } from '@supabase/supabase-js';

import { LIBRARY_KINDS } from './exercise-library';
import type { Activity, Intensity } from './nutrition';
import { supabase } from './supabase';
import type { Exercise, PlanSession } from './training-plan-logic';
import {
  clean,
  exercisesFromPlan,
  exercisesToRepeat,
  guessKind,
  keepDone,
  latestByName,
  nameKey,
  plannedSets,
  type ExerciseEntry,
  type ExerciseKind,
  type NewExercise,
  type Workout,
  type WorkoutExercise,
  type WorkoutSet,
  type WorkoutSource,
} from './workout-logic';

const WORKOUT_COLUMNS =
  'id,date,title,activity,intensity,status,source,focus,plan,planned_min,notes,plan_session_id,coach_chat_id,session_id,started_at,ended_at,created_at';
const EXERCISE_COLUMNS = 'id,workout_id,position,name,kind,target,notes,sets,created_at';

export interface WorkoutWithExercises extends Workout {
  exercises: WorkoutExercise[];
}

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

function normaliseWorkout(w: Workout): Workout {
  return { ...w, plan: Array.isArray(w.plan) ? w.plan : [], focus: w.focus ?? '' };
}
const normaliseExercise = (e: WorkoutExercise): WorkoutExercise => ({ ...e, sets: Array.isArray(e.sets) ? e.sets : [], target: e.target ?? '' });

/** The workout under way, if any (null too if the tables aren't there yet). */
export async function getActiveWorkout(): Promise<Workout | null> {
  const res = await supabase.from('workouts').select(WORKOUT_COLUMNS).eq('status', 'active').maybeSingle();
  if (res.error) return null;
  return res.data ? normaliseWorkout(res.data as Workout) : null;
}

export async function getWorkout(id: string): Promise<WorkoutWithExercises> {
  const [w, ex] = await Promise.all([
    supabase.from('workouts').select(WORKOUT_COLUMNS).eq('id', id).single(),
    supabase.from('workout_exercises').select(EXERCISE_COLUMNS).eq('workout_id', id).order('position'),
  ]);
  fail(w.error);
  fail(ex.error);
  return { ...normaliseWorkout(w.data as Workout), exercises: (ex.data as WorkoutExercise[]).map(normaliseExercise) };
}

/** Finished workouts, newest first, each with its exercises (for history and stats). */
export async function listDoneWorkouts(limit = 200): Promise<WorkoutWithExercises[]> {
  const res = await supabase
    .from('workouts')
    .select(`${WORKOUT_COLUMNS},workout_exercises(${EXERCISE_COLUMNS})`)
    .eq('status', 'done')
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (res.error) return [];
  return (res.data as (Workout & { workout_exercises: WorkoutExercise[] })[]).map(({ workout_exercises, ...w }) => ({
    ...normaliseWorkout(w),
    exercises: (workout_exercises ?? []).map(normaliseExercise).sort((a, b) => a.position - b.position),
  }));
}

/** Workouts ready to start (added from the coach), soonest first. */
export async function listPlannedWorkouts(): Promise<Workout[]> {
  const res = await supabase.from('workouts').select(WORKOUT_COLUMNS).eq('status', 'planned').order('date').limit(30);
  if (res.error) return [];
  return (res.data as Workout[]).map(normaliseWorkout);
}

/** Workouts made for these plan sessions or coach replies (to show "Open" instead of "Start"). */
export async function workoutsFor(kind: 'plan_session_id' | 'coach_chat_id', ids: string[]): Promise<Workout[]> {
  if (!ids.length) return [];
  const res = await supabase.from('workouts').select(WORKOUT_COLUMNS).in(kind, ids);
  if (res.error) return [];
  return (res.data as Workout[]).map(normaliseWorkout);
}

// ───────────── history ─────────────

type HistoryRow = { name: string; kind: ExerciseKind; sets: WorkoutSet[]; workout_id: string; workouts: { date: string; title: string; status: string } | null };

function toEntries(rows: HistoryRow[]): (ExerciseEntry & { name: string })[] {
  return rows
    .filter((r) => r.workouts?.status === 'done')
    .map((r) => ({ name: r.name, date: r.workouts!.date, workoutId: r.workout_id, title: r.workouts!.title, kind: r.kind, sets: r.sets ?? [] }));
}

/** Every finished time you did an exercise, newest first. */
export async function exerciseHistory(name: string, limit = 100): Promise<ExerciseEntry[]> {
  const res = await supabase
    .from('workout_exercises')
    .select('name,kind,sets,workout_id,workouts!inner(date,title,status)')
    .eq('name_key', nameKey(name))
    .eq('workouts.status', 'done')
    .order('created_at', { ascending: false })
    .limit(limit);
  fail(res.error);
  return toEntries(res.data as unknown as HistoryRow[]).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** The last time you did each of these exercises (leaving out the workout you're in). */
export async function lastTimes(names: string[], exceptWorkout?: string): Promise<Map<string, ExerciseEntry>> {
  const keys = [...new Set(names.map(nameKey))].filter(Boolean);
  if (!keys.length) return new Map();
  const res = await supabase
    .from('workout_exercises')
    .select('name,kind,sets,workout_id,workouts!inner(date,title,status)')
    .in('name_key', keys)
    .eq('workouts.status', 'done')
    .order('created_at', { ascending: false })
    .limit(Math.min(400, keys.length * 12));
  if (res.error) return new Map();
  return latestByName(toEntries(res.data as unknown as HistoryRow[]), exceptWorkout);
}

/**
 * Every finished time you did each of these exercises, newest first, by name key (leaving out
 * the workout you're in): enough for "last time" and for spotting records.
 */
export async function historyByName(names: string[], exceptWorkout?: string): Promise<Map<string, ExerciseEntry[]>> {
  const keys = [...new Set(names.map(nameKey))].filter(Boolean);
  const out = new Map<string, ExerciseEntry[]>();
  if (!keys.length) return out;
  const res = await supabase
    .from('workout_exercises')
    .select('name,kind,sets,workout_id,workouts!inner(date,title,status)')
    .in('name_key', keys)
    .eq('workouts.status', 'done')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (res.error) return out;
  const rows = toEntries(res.data as unknown as HistoryRow[])
    .filter((r) => r.workoutId !== exceptWorkout)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const r of rows) {
    const k = nameKey(r.name);
    out.set(k, [...(out.get(k) ?? []), r]);
  }
  return out;
}

/** Exercises you've logged, most recent first (one per name), with how you record them. */
export async function myExercises(): Promise<{ name: string; kind: ExerciseKind; last: string }[]> {
  const res = await supabase.from('workout_exercises').select('name,kind,created_at').order('created_at', { ascending: false }).limit(600);
  if (res.error) return [];
  const seen = new Set<string>();
  const out: { name: string; kind: ExerciseKind; last: string }[] = [];
  for (const r of res.data as { name: string; kind: ExerciseKind; created_at: string }[]) {
    const k = nameKey(r.name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ name: r.name, kind: r.kind, last: r.created_at.slice(0, 10) });
  }
  return out;
}

/** The kind you last used for each exercise, falling back to the library's. */
function knownKinds(names: string[]): Map<string, ExerciseKind> {
  const out = new Map<string, ExerciseKind>();
  for (const n of names) {
    const k = LIBRARY_KINDS.get(nameKey(n));
    if (k) out.set(nameKey(n), k);
  }
  return out;
}

// ───────────── making workouts ─────────────

interface NewWorkout {
  date: string;
  title: string;
  activity?: Activity;
  intensity?: Intensity;
  status: 'planned' | 'active';
  source: WorkoutSource;
  focus?: string;
  plan?: Exercise[];
  planned_min?: number | null;
  plan_session_id?: string | null;
  coach_chat_id?: string | null;
}

const ACTIVE_CLASH = 'You’ve a workout under way already. Finish or cancel it first.';

function explain(e: { message: string; code?: string } | null) {
  if (!e) return;
  if (e.code === '23505' && /workouts_one_active/.test(e.message)) throw new Error(ACTIVE_CLASH);
  throw new Error(e.message);
}

async function insertExercises(workoutId: string, list: NewExercise[], from = 0): Promise<void> {
  if (!list.length) return;
  const res = await supabase
    .from('workout_exercises')
    .insert(list.map((e, i) => ({ workout_id: workoutId, position: from + i, name: e.name, kind: e.kind, target: e.target, notes: e.notes, sets: e.sets.map(clean) })));
  fail(res.error);
}

async function createWorkout(w: NewWorkout, exercises: NewExercise[] = []): Promise<string> {
  const res = await supabase
    .from('workouts')
    .insert({ ...w, title: w.title.trim().slice(0, 80) || 'Workout', started_at: w.status === 'active' ? new Date().toISOString() : null })
    .select('id')
    .single();
  explain(res.error);
  const id = (res.data as { id: string }).id;
  try {
    await insertExercises(id, exercises);
  } catch (e) {
    await supabase.from('workouts').delete().eq('id', id);
    throw e;
  }
  return id;
}

/** A new, empty workout under way. */
export const startEmptyWorkout = (date: string, title = 'Workout') => createWorkout({ date, title, status: 'active', source: 'self' });

/** Starts a planned workout: its prescription becomes sets, filled from what you did last time. */
export async function startWorkout(w: Workout, today: string): Promise<void> {
  if (w.status !== 'planned') return;
  const names = w.plan.map((e) => e.name);
  const last = await lastTimes(names, w.id);
  const known = knownKinds(names);
  const existing = await supabase.from('workout_exercises').select('id', { count: 'exact', head: true }).eq('workout_id', w.id);
  // Done today, whatever day it was meant for.
  const res = await supabase.from('workouts').update({ status: 'active', date: today, started_at: new Date().toISOString() }).eq('id', w.id);
  explain(res.error);
  if (!existing.count) await insertExercises(w.id, exercisesFromPlan(w.plan, last, known));
}

/** The workout for a session in your plan: the one already made, else a new one under way. */
export async function workoutForPlanSession(s: PlanSession, date: string): Promise<string> {
  const [found] = await workoutsFor('plan_session_id', [s.id]);
  if (found) {
    if (found.status === 'planned') await startWorkout(found, date);
    return found.id;
  }
  const names = s.exercises.map((e) => e.name);
  const last = await lastTimes(names);
  const known = knownKinds(names);
  return createWorkout(
    {
      date,
      title: s.title,
      activity: s.activity,
      intensity: s.intensity,
      status: 'active',
      source: 'plan',
      focus: s.focus,
      plan: s.exercises,
      planned_min: s.duration_min,
      plan_session_id: s.id,
    },
    exercisesFromPlan(s.exercises, last, known),
  );
}

export interface CoachWorkout {
  date: string;
  title: string;
  activity: Activity;
  duration_min: number;
  intensity: Intensity;
  focus?: string;
  exercises: Exercise[];
}

/** Adds a workout the coach suggested to your log, ready to start. */
export async function addCoachWorkout(chatId: string, w: CoachWorkout, today: string): Promise<string> {
  const [found] = await workoutsFor('coach_chat_id', [chatId]);
  if (found) return found.id;
  return createWorkout({
    date: w.date < today ? today : w.date,
    title: w.title,
    activity: w.activity,
    intensity: w.intensity,
    status: 'planned',
    source: 'coach',
    focus: w.focus ?? '',
    plan: w.exercises,
    planned_min: w.duration_min,
    coach_chat_id: chatId,
  });
}

/** An earlier workout again, under way now. */
export async function repeatWorkout(w: WorkoutWithExercises, date: string): Promise<string> {
  return createWorkout(
    { date, title: w.title, activity: w.activity, intensity: w.intensity, status: 'active', source: 'repeat', focus: w.focus, plan: w.plan },
    exercisesToRepeat(w.exercises),
  );
}

// ───────────── changing workouts ─────────────

export async function updateWorkout(
  id: string,
  patch: Partial<Pick<Workout, 'title' | 'notes' | 'date' | 'activity' | 'intensity' | 'started_at'>>,
): Promise<void> {
  fail((await supabase.from('workouts').update(patch).eq('id', id)).error);
}

export async function saveExercise(id: string, patch: Partial<Pick<WorkoutExercise, 'name' | 'kind' | 'notes' | 'sets' | 'position'>>): Promise<void> {
  const body = patch.sets ? { ...patch, sets: patch.sets.map(clean) } : patch;
  fail((await supabase.from('workout_exercises').update(body).eq('id', id)).error);
}

/** Adds exercises to a workout, with sets filled from last time. */
export async function addExercises(workoutId: string, picks: { name: string; kind?: ExerciseKind }[], from: number): Promise<void> {
  const last = await lastTimes(
    picks.map((p) => p.name),
    workoutId,
  );
  const list = picks.map((p) => {
    const name = p.name.trim().slice(0, 80);
    const prev = last.get(nameKey(name));
    const kind = p.kind ?? prev?.kind ?? guessKind(name, null, LIBRARY_KINDS.get(nameKey(name)));
    return { name, kind, target: '', notes: null, sets: plannedSets(kind, null, prev?.sets) };
  });
  await insertExercises(workoutId, list, from);
}

export async function removeExercise(id: string): Promise<void> {
  fail((await supabase.from('workout_exercises').delete().eq('id', id)).error);
}

/** Saves a new order (positions follow the list). */
export async function reorderExercises(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id, position) => supabase.from('workout_exercises').update({ position }).eq('id', id)));
}

/**
 * Finishes a workout: keeps only the sets you ticked, logs it as training for the day (so your
 * targets count it) and ticks off the plan session it was for.
 */
export async function finishWorkout(
  w: WorkoutWithExercises,
  opts: { minutes: number; intensity: Intensity; notes: string | null; startTime?: string | null },
): Promise<void> {
  const { keep, drop } = keepDone(w.exercises);
  if (drop.length) fail((await supabase.from('workout_exercises').delete().in('id', drop)).error);
  for (const e of keep) {
    const before = w.exercises.find((x) => x.id === e.id);
    if (before && before.sets.length !== e.sets.length) await saveExercise(e.id, { sets: e.sets });
  }

  const session = {
    date: w.date,
    activity: w.activity,
    duration_min: Math.max(1, Math.min(1440, Math.round(opts.minutes))),
    intensity: opts.intensity,
    notes: w.title.slice(0, 200),
    ...(opts.startTime ? { start_time: opts.startTime } : null),
  };
  let sessionId = w.session_id;
  if (sessionId) {
    fail((await supabase.from('training_sessions').update(session).eq('id', sessionId)).error);
  } else {
    const res = await supabase.from('training_sessions').insert(session).select('id').single();
    fail(res.error);
    sessionId = (res.data as { id: string }).id;
  }

  const ended = w.ended_at ?? new Date().toISOString();
  fail(
    (
      await supabase
        .from('workouts')
        .update({ status: 'done', ended_at: ended, intensity: opts.intensity, notes: opts.notes, session_id: sessionId })
        .eq('id', w.id)
    ).error,
  );
  if (w.plan_session_id) await supabase.from('plan_sessions').update({ status: 'done', session_id: sessionId }).eq('id', w.plan_session_id);
}

/**
 * Stops a workout without saving it. One that came ready-made (from the coach) goes back to
 * being ready to start; anything else is deleted.
 */
export async function cancelWorkout(w: Workout): Promise<void> {
  if (w.source === 'coach') {
    fail((await supabase.from('workout_exercises').delete().eq('workout_id', w.id)).error);
    fail((await supabase.from('workouts').update({ status: 'planned', started_at: null }).eq('id', w.id)).error);
    return;
  }
  fail((await supabase.from('workouts').delete().eq('id', w.id)).error);
}

/** Deletes a workout, the training it was logged as, and puts its plan session back. */
export async function deleteWorkout(w: Workout): Promise<void> {
  fail((await supabase.from('workouts').delete().eq('id', w.id)).error);
  if (w.session_id) await supabase.from('training_sessions').delete().eq('id', w.session_id);
  if (w.plan_session_id) await supabase.from('plan_sessions').update({ status: 'planned', session_id: null }).eq('id', w.plan_session_id);
}

// ───────────── demos ─────────────

export interface DemoVideo {
  id: string;
  title: string;
  channel: string;
  seconds?: number | null;
}

/** YouTube demonstrations for an exercise, best first (looked up once, then remembered). */
export async function findDemos(name: string, refresh = false): Promise<DemoVideo[]> {
  if (!refresh) {
    const cached = await supabase.from('exercise_demos').select('videos').eq('name_key', nameKey(name)).maybeSingle();
    const videos = (cached.data as { videos: DemoVideo[] } | null)?.videos;
    if (videos?.length) return videos;
  }
  const { data, error } = await supabase.functions.invoke('exercise-demo', { body: { name, refresh } });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const b = await (error.context as Response).json().catch(() => null);
      throw new Error(b?.error ?? 'Couldn’t look for a video just now.');
    }
    throw new Error('Couldn’t look for a video. Check your connection and try again.');
  }
  return (data as { videos: DemoVideo[] }).videos ?? [];
}

export const youtubeUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
export const youtubeSearchUrl = (name: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercise how to proper form`)}`;
export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
