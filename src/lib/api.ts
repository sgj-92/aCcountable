import { addDays } from './dates';
import { eatenMinutes, type MealKey } from './meals';
import type { Activity, Goal, Intensity, Lifestyle, Sex } from './nutrition';
import { supabase } from './supabase';

export type Meal = MealKey;

export interface Profile {
  id: string;
  display_name: string | null;
  sex: Sex | null;
  birth_date: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  lifestyle: Lifestyle;
  goal: Goal;
  goal_rate_kg_per_week: number;
  protein_g_per_kg: number;
  fat_pct: number;
  training_eat_back_pct: number;
  /** Custom meal names in display order; null = Breakfast/Lunch/Dinner/Snacks. */
  meal_slots: { key: Meal; label: string }[] | null;
  /** Intermittent-fasting eating window as "HH:MM"; both null when not fasting. */
  eating_window_start: string | null;
  eating_window_end: string | null;
  /** Accepted correction to estimated maintenance calories (from weigh-ins). */
  maintenance_adjust_kcal: number;
  /** Daily water goal, in ml. */
  water_target_ml: number;
  /** When the weigh-in correction last stepped by itself (at most weekly). */
  maintenance_adjusted_on: string | null;
  /** Today names meals Meal 1, Meal 2… ('meals') or by the time eaten ('time'). */
  meal_mode: 'meals' | 'time';
  /**
   * Spread a day over (or under) target across the rest of the week. Off by default: going over
   * is just recorded, and weigh-ins correct the base from what was actually eaten.
   */
  week_balancing: boolean;
  /** The simple version: a daily check-in instead of the full diary. */
  simple_mode: boolean;
  /** Pantry categories in order; null = Foods / Drinks / Snacks. */
  pantry_categories?: string[] | null;
  /**
   * 'fuel': protein by body weight, fat from rest-day calories, carbs fill the rest (training adds
   * carbs). 'split': fixed percentages of each day's calories (training adds all three).
   */
  macro_mode: 'fuel' | 'split';
  split_protein_pct: number;
  split_carbs_pct: number;
  split_fat_pct: number;
}

export interface TrainingSession {
  id: string;
  date: string;
  activity: Activity;
  duration_min: number;
  intensity: Intensity;
  kcal_override: number | null;
  /** Total calories WHOOP recorded, once the session is done. */
  actual_kcal: number | null;
  actual_duration_min: number | null;
  /** Exact WHOOP activity name it was picked as, e.g. "Running". */
  whoop_activity: string | null;
  notes: string | null;
  /** Local start time "HH:MM", if given (used to time meals around training). */
  start_time?: string | null;
  /** Set when the session came from Ledger: its reference there. */
  external_ref?: string | null;
  /** Planned, then marked as didn't happen: it stays on the day but adds nothing. */
  missed?: boolean;
}

export interface FoodEntry {
  id: string;
  date: string;
  meal: Meal;
  name: string;
  serving: string | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  /** Weight eaten in grams, when known (weighed foods and photo estimates). */
  grams: number | null;
  source: 'manual' | 'photo' | 'usda' | 'off';
  /** USDA fdcId or Open Food Facts barcode. */
  source_ref: string | null;
  ai_confidence: 'low' | 'medium' | 'high' | null;
  created_at: string;
  /** When it was eaten, minutes after midnight; null = when it was logged. */
  eaten_at?: number | null;
  /** Grouped with other foods as one ("Latte w/ oat milk"): the same id on each, and the group's name. */
  group_id?: string | null;
  group_name?: string | null;
  /** Where it sits in its meal on Today (dragged into place); null = in the order it was logged. */
  position?: number | null;
}

export type NewTrainingSession = Omit<TrainingSession, 'id'>;
export type NewFoodEntry = Omit<FoodEntry, 'id' | 'created_at'>;

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

// Postgres numeric can arrive as a string depending on precision; normalise.
const num = (v: unknown) => (v == null ? v : Number(v)) as number;

export function normaliseProfile(p: Profile): Profile {
  return {
    ...p,
    height_cm: p.height_cm == null ? null : num(p.height_cm),
    weight_kg: p.weight_kg == null ? null : num(p.weight_kg),
    goal_rate_kg_per_week: num(p.goal_rate_kg_per_week),
    protein_g_per_kg: num(p.protein_g_per_kg),
    fat_pct: num(p.fat_pct),
    meal_slots: p.meal_slots ?? null,
    // Postgres time comes back as "HH:MM:SS".
    eating_window_start: p.eating_window_start ? p.eating_window_start.slice(0, 5) : null,
    eating_window_end: p.eating_window_end ? p.eating_window_end.slice(0, 5) : null,
    // 0 until the burn-correction migration is applied.
    maintenance_adjust_kcal: p.maintenance_adjust_kcal == null ? 0 : num(p.maintenance_adjust_kcal),
    // 2.5 L until the water migration is applied.
    water_target_ml: p.water_target_ml == null ? 2500 : num(p.water_target_ml),
    maintenance_adjusted_on: p.maintenance_adjusted_on ?? null,
    meal_mode: p.meal_mode === 'time' ? 'time' : 'meals',
    week_balancing: p.week_balancing === true,
    simple_mode: p.simple_mode === true,
    // Defaults until the macro-split migration is applied.
    macro_mode: p.macro_mode === 'split' ? 'split' : 'fuel',
    split_protein_pct: p.split_protein_pct == null ? 30 : num(p.split_protein_pct),
    split_carbs_pct: p.split_carbs_pct == null ? 40 : num(p.split_carbs_pct),
    split_fat_pct: p.split_fat_pct == null ? 30 : num(p.split_fat_pct),
    pantry_categories: Array.isArray(p.pantry_categories) && p.pantry_categories.length ? p.pantry_categories : null,
  };
}

export function normaliseFood(f: FoodEntry): FoodEntry {
  return {
    ...f,
    protein_g: num(f.protein_g),
    carbs_g: num(f.carbs_g),
    fat_g: num(f.fat_g),
    grams: f.grams == null ? null : num(f.grams),
  };
}

export function isProfileComplete(p: Profile | null | undefined): p is Profile & {
  sex: Sex;
  birth_date: string;
  height_cm: number;
  weight_kg: number;
} {
  return !!p && !!p.sex && !!p.birth_date && !!p.height_cm && !!p.weight_kg;
}

// ───────────── profile ─────────────

export async function getProfile(): Promise<Profile> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw new Error('Not signed in');
  const res = await supabase.from('profiles').select('*').eq('id', auth.user.id).maybeSingle();
  if (res.error) throw new Error(res.error.message);
  const existing = res.data as unknown as Profile | null;
  if (existing) return normaliseProfile(existing);
  // Trigger normally creates it; fall back in case the account predates the trigger.
  const created = unwrap(await supabase.from('profiles').insert({ id: auth.user.id }).select().single());
  return normaliseProfile(created as unknown as Profile);
}

export async function updateProfile(id: string, patch: Partial<Omit<Profile, 'id'>>): Promise<Profile> {
  const res = await supabase.from('profiles').update(patch).eq('id', id).select().single();
  return normaliseProfile(unwrap(res) as Profile);
}

// ───────────── training ─────────────

const SESSION_COLUMNS =
  'id,date,activity,duration_min,intensity,kcal_override,actual_kcal,actual_duration_min,whoop_activity,notes,start_time,external_ref,missed';

// Postgres time comes back as "HH:MM:SS".
export const normaliseSession = (s: TrainingSession): TrainingSession => ({ ...s, start_time: s.start_time ? s.start_time.slice(0, 5) : null });

export async function listSessions(from: string, to: string): Promise<TrainingSession[]> {
  const res = await supabase
    .from('training_sessions')
    .select(SESSION_COLUMNS)
    .gte('date', from)
    .lte('date', to)
    .order('date')
    .order('created_at');
  return (unwrap(res) as TrainingSession[]).map(normaliseSession);
}

export async function getSession(id: string): Promise<TrainingSession> {
  const res = await supabase
    .from('training_sessions')
    .select(SESSION_COLUMNS)
    .eq('id', id)
    .single();
  return normaliseSession(unwrap(res) as TrainingSession);
}

export async function saveSession(session: NewTrainingSession, id?: string): Promise<void> {
  const res = id
    ? await supabase.from('training_sessions').update(session).eq('id', id)
    : await supabase.from('training_sessions').insert(session);
  if (res.error) throw new Error(res.error.message);
}

/** Mark a session as didn't happen (or, with false, as happened after all). */
export async function setSessionMissed(id: string, missed: boolean): Promise<void> {
  const res = await supabase.from('training_sessions').update({ missed }).eq('id', id);
  if (res.error) throw new Error(/missed/.test(res.error.message) ? 'This needs the latest update. Try again in a few minutes.' : res.error.message);
}

export async function deleteSession(id: string): Promise<void> {
  const res = await supabase.from('training_sessions').delete().eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** Copy every session from the week before `weekStart` into the week of `weekStart`. */
export async function copyPreviousWeek(weekStart: string): Promise<number> {
  const prev = await listSessions(addDays(weekStart, -7), addDays(weekStart, -1));
  if (prev.length === 0) return 0;
  const rows: NewTrainingSession[] = prev.map(({ id: _id, ...s }) => ({ ...s, date: addDays(s.date, 7) }));
  const res = await supabase.from('training_sessions').insert(rows);
  if (res.error) throw new Error(res.error.message);
  return rows.length;
}

// ───────────── food ─────────────

const FOOD_COLUMNS =
  'id,date,meal,name,serving,kcal,protein_g,carbs_g,fat_g,grams,source,source_ref,ai_confidence,created_at,eaten_at,group_id,group_name,position';

export async function listFood(from: string, to: string): Promise<FoodEntry[]> {
  const res = await supabase
    .from('food_entries')
    .select(FOOD_COLUMNS)
    .gte('date', from)
    .lte('date', to)
    .order('created_at');
  return (unwrap(res) as FoodEntry[]).map(normaliseFood);
}

export async function getFood(id: string): Promise<FoodEntry> {
  const res = await supabase.from('food_entries').select(FOOD_COLUMNS).eq('id', id).single();
  return normaliseFood(unwrap(res) as FoodEntry);
}

export async function getFoods(ids: string[]): Promise<FoodEntry[]> {
  if (ids.length === 0) return [];
  const res = await supabase.from('food_entries').select(FOOD_COLUMNS).in('id', ids);
  const rows = (unwrap(res) as FoodEntry[]).map(normaliseFood);
  return ids.flatMap((id) => rows.filter((r) => r.id === id));
}

export async function addFood(entries: NewFoodEntry[]): Promise<void> {
  const res = await supabase.from('food_entries').insert(entries);
  if (res.error) throw new Error(res.error.message);
}

/** Adds one entry and returns its id. */
export async function addFoodEntry(entry: NewFoodEntry): Promise<string> {
  const res = await supabase.from('food_entries').insert(entry).select('id').single();
  if (res.error) throw new Error(res.error.message);
  return (res.data as { id: string }).id;
}

/** The same change to several entries, e.g. moving a whole meal or setting its time. */
export async function updateFoods(ids: string[], patch: Partial<NewFoodEntry>): Promise<void> {
  if (ids.length === 0) return;
  const res = await supabase.from('food_entries').update(patch).in('id', ids);
  if (res.error) throw new Error(res.error.message);
}

export async function updateFood(id: string, patch: Partial<NewFoodEntry>): Promise<void> {
  const res = await supabase.from('food_entries').update(patch).eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** A new id for a group of foods. */
export const newGroupId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** Groups foods as one, named (they take the first one's meal and time, so they stay together). */
export async function groupFoods(entries: FoodEntry[], name: string): Promise<void> {
  const at = (e: FoodEntry) => eatenMinutes(e) ?? 1e9;
  const first = [...entries].sort((a, b) => at(a) - at(b))[0];
  if (!first) return;
  await updateFoods(
    entries.map((e) => e.id),
    {
      group_id: newGroupId(),
      group_name: name.trim().slice(0, 200),
      meal: first.meal,
      eaten_at: eatenMinutes(first),
      date: first.date,
    },
  );
}

export async function ungroupFoods(ids: string[]): Promise<void> {
  await updateFoods(ids, { group_id: null, group_name: null });
}

/** Copies of entries (e.g. "log again"), with any groups among them kept together under new ids. */
export function copyEntries(entries: FoodEntry[], patch: Partial<NewFoodEntry>): NewFoodEntry[] {
  const ids = new Map<string, string>();
  return entries.map(({ id: _id, created_at: _created, ...rest }) => ({
    ...rest,
    position: null,
    group_id: rest.group_id ? (ids.get(rest.group_id) ?? ids.set(rest.group_id, newGroupId()).get(rest.group_id)!) : null,
    ...patch,
  }));
}

export async function deleteFood(id: string): Promise<void> {
  const res = await supabase.from('food_entries').delete().eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** Most recently logged distinct foods, for quick re-adding. */
export async function recentFoods(limit = 15): Promise<FoodEntry[]> {
  const res = await supabase
    .from('food_entries')
    .select(FOOD_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(100);
  const seen = new Set<string>();
  const out: FoodEntry[] = [];
  for (const f of (unwrap(res) as FoodEntry[]).map(normaliseFood)) {
    const key = `${f.name.toLowerCase()}|${f.serving ?? ''}|${f.kcal}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
    if (out.length >= limit) break;
  }
  return out;
}


// ───────────── diary-only days ─────────────

/** Dates marked "diary only" (food logged for the record, not counted). Empty if the table isn't there yet. */
export async function listDiaryDays(from: string, to: string): Promise<string[]> {
  const res = await supabase.from('diary_days').select('date').gte('date', from).lte('date', to);
  if (res.error) return [];
  return (res.data as { date: string }[]).map((d) => d.date);
}

export async function setDiaryDay(date: string, diaryOnly: boolean): Promise<void> {
  const res = diaryOnly
    ? await supabase.from('diary_days').upsert({ date }, { onConflict: 'user_id,date', ignoreDuplicates: true })
    : await supabase.from('diary_days').delete().eq('date', date);
  if (res.error) throw new Error(res.error.message);
}

// ───────────── written days ─────────────

/** Days written out in your own words, by date, exactly as typed. Empty if the table isn't there yet. */
export async function listDayNotes(from: string, to: string): Promise<Record<string, string>> {
  const res = await supabase.from('day_notes').select('date,body').gte('date', from).lte('date', to);
  if (res.error) return {};
  return Object.fromEntries((res.data as { date: string; body: string }[]).map((n) => [n.date, n.body]));
}

/** Saves the day as written (an empty text removes it). */
export async function setDayNote(date: string, body: string): Promise<void> {
  const text = body.trim();
  const res = text
    ? await supabase
        .from('day_notes')
        .upsert({ date, body: text.slice(0, 4000), updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' })
    : await supabase.from('day_notes').delete().eq('date', date);
  if (res.error) throw new Error(res.error.message);
}

// ───────────── closed days ─────────────

/** Dates you've closed (finished logging). Empty if the table isn't there yet. */
export async function listClosedDays(from: string, to: string): Promise<string[]> {
  const res = await supabase.from('closed_days').select('date').gte('date', from).lte('date', to);
  if (res.error) return [];
  return (res.data as { date: string }[]).map((d) => d.date);
}

export async function setClosedDay(date: string, closed: boolean): Promise<void> {
  const res = closed
    ? await supabase.from('closed_days').upsert({ date }, { onConflict: 'user_id,date', ignoreDuplicates: true })
    : await supabase.from('closed_days').delete().eq('date', date);
  if (res.error) throw new Error(res.error.message);
}

/** The days in [from, to] with any food logged (for the calendar's dots). */
export async function listLoggedDates(from: string, to: string): Promise<string[]> {
  const res = await supabase.from('food_entries').select('date').gte('date', from).lte('date', to);
  if (res.error) return [];
  return [...new Set((res.data as { date: string }[]).map((d) => d.date))];
}

// ───────────── weigh-ins ─────────────

export interface WeighInRow {
  id: string;
  date: string;
  weight_kg: number;
  /** Counts for tracking (false: a habit-only reading, left out of the trend and charts). */
  official: boolean;
}

export async function listWeighIns(from: string): Promise<WeighInRow[]> {
  const res = await supabase.from('weigh_ins').select('id,date,weight_kg,official').gte('date', from).order('date');
  if (res.error) throw new Error(res.error.message);
  return (res.data as unknown as WeighInRow[]).map((w) => ({ ...w, weight_kg: Number(w.weight_kg), official: w.official !== false }));
}

/**
 * One weigh-in per day: logging again replaces that day's value. `official`: whether it counts
 * for tracking (left as it was when not given; new readings count).
 */
export async function saveWeighIn(date: string, weightKg: number, official?: boolean): Promise<void> {
  const res = await supabase
    .from('weigh_ins')
    .upsert({ date, weight_kg: weightKg, ...(official === undefined ? {} : { official }) }, { onConflict: 'user_id,date' });
  if (res.error) throw new Error(res.error.message);
}

export async function deleteWeighIn(id: string): Promise<void> {
  const res = await supabase.from('weigh_ins').delete().eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

// ───────────── WHOOP history ─────────────

export interface WhoopWorkoutRow {
  started_at: string;
  date: string;
  activity_name: string;
  activity: Activity;
  duration_min: number;
  kcal: number;
}

/** Recent imported workouts (enough to learn burn rates). */
export async function listWhoopWorkouts(limit = 400): Promise<WhoopWorkoutRow[]> {
  const res = await supabase
    .from('whoop_workouts')
    .select('started_at,date,activity_name,activity,duration_min,kcal')
    .order('started_at', { ascending: false })
    .limit(limit);
  if (res.error) throw new Error(res.error.message);
  return (res.data as unknown as WhoopWorkoutRow[]).map((w) => ({ ...w, duration_min: Number(w.duration_min) }));
}

export async function upsertWhoopWorkouts(
  rows: (Omit<WhoopWorkoutRow, 'started_at'> & { started_at: string; strain: number | null; avg_hr: number | null })[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    const res = await supabase
      .from('whoop_workouts')
      .upsert(rows.slice(i, i + 500), { onConflict: 'user_id,started_at' });
    if (res.error) throw new Error(res.error.message);
  }
}

/** Sessions in a date range that haven't been confirmed with an actual burn. */
export async function listUnconfirmedSessions(from: string, to: string): Promise<TrainingSession[]> {
  const res = await supabase
    .from('training_sessions')
    .select(SESSION_COLUMNS)
    .gte('date', from)
    .lte('date', to)
    .is('actual_kcal', null)
    .eq('missed', false);
  if (res.error) throw new Error(res.error.message);
  return res.data as unknown as TrainingSession[];
}

/** Records what a session really burned (and, from a tracker, when it started: meals are timed around it). */
export async function confirmSession(
  id: string,
  actualKcal: number,
  actualDurationMin: number | null,
  startTime?: string | null,
): Promise<void> {
  const res = await supabase
    .from('training_sessions')
    .update({
      actual_kcal: Math.round(actualKcal),
      actual_duration_min: actualDurationMin,
      ...(startTime ? { start_time: startTime } : {}),
    })
    .eq('id', id);
  if (res.error) throw new Error(res.error.message);
}
