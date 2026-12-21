/**
 * Day types: presets agreed with a coach ("Rest day", "Padel day"). Each holds
 * the day's calorie and macro targets, the training it assumes, and the meals
 * (foods with set portions). Picking one for a date fills that day's plan and
 * planned sessions; the target is the agreed number, nudged only by the week
 * balance and by training that differs from what the day assumed.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';

import type { Meal, NewTrainingSession, TrainingSession } from './api';
import type { PantryItem } from './pantry';
import type { Activity, DayTarget, Intensity } from './nutrition';
import { hasLedgerPlan } from './plan-meals';
import type { PlanItem } from './plans';
import { supabase } from './supabase';

export interface DayTypeSession {
  activity: Activity;
  /** WHOOP activity name, so estimates use your own history ("Padel"). */
  whoop_activity: string | null;
  duration_min: number;
  intensity: Intensity;
}

export interface DayTypeFood {
  meal: Meal;
  name: string;
  /** Agreed portion in grams. */
  grams: number;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  unit_name: string | null;
  unit_g: number | null;
  pantry_id: string | null;
  source: 'ai' | 'usda' | 'off' | 'manual';
  source_ref: string | null;
}

export interface DayType {
  id: string;
  name: string;
  position: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  sessions: DayTypeSession[];
  meals: DayTypeFood[];
  notes: string | null;
}

export type NewDayType = Omit<DayType, 'id'>;

/** Sessions created from a day type carry this note, so switching day type can replace them. */
export const DAY_TYPE_NOTE = 'Planned with day type';

const COLUMNS = 'id,name,position,kcal,protein_g,carbs_g,fat_g,sessions,meals,notes';
const round1 = (n: number) => Math.round(n * 10) / 10;

export function normaliseDayType(d: DayType): DayType {
  return { ...d, sessions: d.sessions ?? [], meals: (d.meals ?? []).map((m) => ({ ...m, grams: Number(m.grams) })) };
}

// ───────────── data ─────────────

/** Empty if the tables aren't there yet (migration not applied). */
export async function listDayTypes(): Promise<DayType[]> {
  const res = await supabase.from('day_types').select(COLUMNS).order('position').order('name');
  if (res.error) return [];
  return (res.data as unknown as DayType[]).map(normaliseDayType);
}

export async function getDayType(id: string): Promise<DayType> {
  const res = await supabase.from('day_types').select(COLUMNS).eq('id', id).single();
  if (res.error) throw new Error(res.error.message);
  return normaliseDayType(res.data as unknown as DayType);
}

export async function saveDayType(d: NewDayType, id?: string): Promise<string> {
  // Only the table's columns (drafts carry extra fields, e.g. whether targets were stated).
  const row: NewDayType = {
    name: d.name,
    position: d.position,
    kcal: d.kcal,
    protein_g: d.protein_g,
    carbs_g: d.carbs_g,
    fat_g: d.fat_g,
    sessions: d.sessions,
    meals: d.meals,
    notes: d.notes,
  };
  const res = id
    ? await supabase.from('day_types').update(row).eq('id', id).select('id').single()
    : await supabase.from('day_types').upsert(row, { onConflict: 'user_id,name' }).select('id').single();
  if (res.error) throw new Error(res.error.message);
  return (res.data as { id: string }).id;
}

export async function deleteDayType(id: string): Promise<void> {
  const res = await supabase.from('day_types').delete().eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** date → the day types it follows (in the order picked), for dates in [from, to]. Empty if the table isn't there yet. */
export async function listAssignments(from: string, to: string): Promise<Record<string, string[]>> {
  type Row = { date: string; day_type_id: string; position?: number };
  const withPosition = await supabase.from('day_assignments').select('date,day_type_id,position').gte('date', from).lte('date', to);
  // Before the combined-day migration there's no position column.
  const res = withPosition.error
    ? await supabase.from('day_assignments').select('date,day_type_id').gte('date', from).lte('date', to)
    : withPosition;
  if (res.error) return {};
  const out: Record<string, string[]> = {};
  const rows = ((res.data ?? []) as Row[]).sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0),
  );
  for (const a of rows) (out[a.date] ??= []).push(a.day_type_id);
  return out;
}

/**
 * Several day types on one day ("HIIT + Padel"), as one: the training of all of them, the
 * calories of a rest day plus each one's extra over it (so agreed numbers stay agreed), protein
 * and fat from the first, carbs taking the difference, and the first one's meals (the plan
 * resizes them to the target). A rest day picked with training days adds nothing.
 *
 * @param restKcal the rest day's calories: your rest day type's, else your lowest day type's.
 */
export function combineDayTypes(chosen: DayType[], restKcal: number): DayType | undefined {
  if (chosen.length <= 1) return chosen[0];
  const training = chosen.filter((t) => t.sessions.length > 0);
  const parts = training.length ? training : chosen;
  if (parts.length === 1) return parts[0];
  const primary = parts[0];
  const kcal = Math.round(restKcal + parts.reduce((t, d) => t + Math.max(0, d.kcal - restKcal), 0));
  const m = dayTypeMacros(primary, kcal);
  const short = (n: string) => n.replace(/\s+day$/i, '');
  return {
    ...primary,
    name: `${parts.map((d) => short(d.name)).join(' + ')} day`.slice(0, 60),
    kcal,
    protein_g: m.proteinG,
    carbs_g: m.carbsG,
    fat_g: m.fatG,
    sessions: parts.flatMap((d) => d.sessions),
    meals: primary.meals,
  };
}

/** The rest-day calories combinations build on: your rest day type's, else your lowest day type's. */
export function restKcalOf(all: DayType[]): number {
  const rest = all.find((t) => t.sessions.length === 0);
  return rest ? rest.kcal : all.length ? Math.min(...all.map((t) => t.kcal)) : 0;
}

/**
 * Sets (or clears) the day type for a date: records it, replaces the not-yet-eaten
 * plan with the day type's meals, and swaps the sessions a previous day type planned
 * for this one's (unless you've logged your own training that day).
 */
export async function assignDayType(date: string, dt: DayType | null): Promise<void> {
  return assignDayTypes(date, dt ? [dt] : [], dt ? [dt] : []);
}

/** Who set a day's day types: you, your program, or aCcountable from the day's training. */
export type AssignmentSource = 'manual' | 'program' | 'training';

/**
 * Sets the day types a date follows (none clears it). `chosen` in the order picked; `all` to
 * combine them (see combineDayTypes). The plan gets the combined day's meals, and its training,
 * except on a day planned in Ledger (its Food Plan wins) and, when set from training, where
 * the training is what Ledger or you logged.
 */
export async function assignDayTypes(
  date: string,
  chosen: DayType[],
  all: DayType[],
  opts: { source?: AssignmentSource; keepPlan?: boolean } = {},
): Promise<void> {
  const source = opts.source ?? 'manual';
  const clear = await supabase.from('day_assignments').delete().eq('date', date);
  if (clear.error) throw new Error(clear.error.message);
  if (chosen.length) {
    const rows = chosen.map((d, i) => ({ date, day_type_id: d.id, position: i }));
    let withPosition = await supabase.from('day_assignments').insert(rows.map((r) => ({ ...r, source })));
    // Before the food-plan migration there's no source column.
    if (withPosition.error && /source/i.test(withPosition.error.message)) {
      withPosition = await supabase.from('day_assignments').insert(rows);
    }
    if (withPosition.error) {
      // Before the combined-day migration: one day type a day, no position.
      if (chosen.length > 1) throw new Error('Combining day types needs the latest update. Try again in a few minutes.');
      const single = await supabase.from('day_assignments').insert({ date, day_type_id: chosen[0].id });
      if (single.error) throw new Error(single.error.message);
    }
  }
  const dt = combineDayTypes(chosen, restKcalOf(all)) ?? null;

  // Plan: drop what hasn't been eaten yet, then add the day type's meals after what has.
  // A day planned in Ledger keeps Ledger's meals (as does a plan you made, when asked).
  if (opts.keepPlan || (await hasLedgerPlan(date))) return replaceSessions(date, dt, source);
  const del = await supabase.from('plan_items').delete().eq('date', date).is('logged_entry_id', null);
  if (del.error) throw new Error(del.error.message);
  if (dt && dt.meals.length) {
    const kept = await supabase.from('plan_items').select('id', { count: 'exact', head: true }).eq('date', date);
    const rows = templatePlanRows(dt, date, kept.count ?? 0);
    const ins = await supabase.from('plan_items').insert(rows);
    if (ins.error) throw new Error(ins.error.message);
  }
  await replaceSessions(date, dt, source);
}

/** Sessions: replace unconfirmed ones a day type planned; keep anything you logged yourself. */
async function replaceSessions(date: string, dt: DayType | null, source: AssignmentSource): Promise<void> {
  const delS = await supabase
    .from('training_sessions')
    .delete()
    .eq('date', date)
    .is('actual_kcal', null)
    .eq('notes', DAY_TYPE_NOTE);
  if (delS.error) throw new Error(delS.error.message);
  // Picked from the day's training: that training is the day's, so add none.
  if (dt && dt.sessions.length && source !== 'training') {
    // Add the day's planned sessions, except ones you already have (e.g. padel logged or from
    // Ledger): each existing session of the same activity covers one planned one.
    const left = await supabase.from('training_sessions').select('activity').eq('date', date);
    if (left.error) throw new Error(left.error.message);
    const toAdd = missingSessions(templateSessions(dt, date), (left.data ?? []).map((r) => r.activity as string));
    if (toAdd.length) {
      const ins = await supabase.from('training_sessions').insert(toAdd);
      if (ins.error) throw new Error(ins.error.message);
    }
  }
}

interface ParsedFood {
  meal: Meal;
  food: string;
  pantry_name: string;
  grams: number;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  unit_name: string;
  unit_g: number;
}

/**
 * Turns a plan agreed with a coach (pasted text) into draft day types, using the
 * pantry's own values for foods that match it.
 */
export async function parseDayTypes(
  text: string,
  meals: { key: string; label: string }[],
  pantry: PantryItem[],
  whoopActivities: string[],
  mode: 'plan' | 'describe' = 'plan',
): Promise<{ dayTypes: (NewDayType & { targetsStated: boolean })[]; notes: string }> {
  const { data, error } = await supabase.functions.invoke<{
    day_types: (Omit<NewDayType, 'meals' | 'position' | 'notes'> & { meals: ParsedFood[]; targets_stated?: boolean })[];
    notes: string;
  }>('parse-day-types', {
    body: {
      text,
      mode,
      meals,
      pantry: pantry.map((p) => ({
        name: p.name,
        kcal_100g: p.kcal_100g,
        protein_100g: p.protein_100g,
        carbs_100g: p.carbs_100g,
        fat_100g: p.fat_100g,
        portion_g: p.portion_g,
        unit_name: p.unit_name,
      })),
      whoop_activities: whoopActivities,
    },
  });
  if (error) {
    let message: string | undefined;
    if (error instanceof FunctionsHttpError) {
      try {
        const b = await error.context.json();
        if (typeof b?.error === 'string') message = b.error;
      } catch {
        // non-JSON body
      }
    }
    if (!message && /not found|404/i.test(error.message)) message = 'The day-type reader isn’t deployed yet.';
    throw new Error(message ?? (error.message || 'Reading the plan failed'));
  }
  const byName = new Map(pantry.map((p) => [p.name.toLowerCase(), p]));
  const dayTypes = (data?.day_types ?? []).map((d, i) => ({
    name: d.name,
    position: i,
    kcal: d.kcal,
    protein_g: d.protein_g,
    carbs_g: d.carbs_g,
    fat_g: d.fat_g,
    sessions: d.sessions,
    notes: null,
    // Older server versions don't say; a pasted plan has its numbers.
    targetsStated: d.targets_stated ?? mode === 'plan',
    meals: d.meals.map((m): DayTypeFood => {
      const p = m.pantry_name ? byName.get(m.pantry_name.toLowerCase()) : undefined;
      return p
        ? {
            meal: m.meal,
            name: p.name,
            grams: m.grams,
            kcal_100g: p.kcal_100g,
            protein_100g: p.protein_100g,
            carbs_100g: p.carbs_100g,
            fat_100g: p.fat_100g,
            unit_name: p.unit_name,
            unit_g: p.unit_g,
            pantry_id: p.id,
            source: p.source,
            source_ref: p.source_ref,
          }
        : {
            meal: m.meal,
            name: m.food,
            grams: m.grams,
            kcal_100g: m.kcal_100g,
            protein_100g: m.protein_100g,
            carbs_100g: m.carbs_100g,
            fat_100g: m.fat_100g,
            unit_name: m.unit_name || null,
            unit_g: m.unit_g || null,
            pantry_id: null,
            source: 'ai',
            source_ref: null,
          };
    }),
  }));
  return { dayTypes, notes: data?.notes ?? '' };
}

// ───────────── pure ─────────────

/** Planned sessions not already on the day: each existing session of an activity covers one planned. */
export function missingSessions<S extends { activity: string }>(planned: S[], existing: string[]): S[] {
  const have = [...existing];
  return planned.filter((s) => {
    const i = have.indexOf(s.activity);
    if (i === -1) return true;
    have.splice(i, 1);
    return false;
  });
}

/** The day type's assumed training as sessions on `date`. */
export function templateSessions(dt: Pick<DayType, 'sessions'>, date: string): NewTrainingSession[] {
  return dt.sessions.map((s) => ({
    date,
    activity: s.activity,
    duration_min: s.duration_min,
    intensity: s.intensity,
    kcal_override: null,
    actual_kcal: null,
    actual_duration_min: null,
    whoop_activity: s.whoop_activity,
    notes: DAY_TYPE_NOTE,
  }));
}

/** Same, as full session objects (for estimating what the day type's training adds). */
export function templateSessionObjects(dt: Pick<DayType, 'sessions'>, date: string): TrainingSession[] {
  return templateSessions(dt, date).map((s, i) => ({ ...s, id: `template-${i}` }));
}

/**
 * The day type's meals as plan items. The agreed portion is the typical amount;
 * the planner may move between half and one and a half times it (whole units for
 * countable foods) to re-balance the day.
 */
export function templatePlanRows(
  dt: Pick<DayType, 'meals'>,
  date: string,
  startPosition: number,
): Omit<PlanItem, 'id' | 'logged_entry_id'>[] {
  return dt.meals.map((f, n) => {
    const unit = f.unit_name && f.unit_g ? f.unit_g : null;
    const snap = (g: number) => (unit ? Math.max(unit, Math.round(g / unit) * unit) : round1(g));
    const typical = snap(f.grams);
    const min = unit ? Math.min(typical, snap(f.grams * 0.5)) : round1(f.grams * 0.5);
    const max = Math.min(5000, Math.max(typical, snap(f.grams * 1.5)));
    return {
      date,
      meal: f.meal,
      position: startPosition + n,
      name: f.name,
      kcal_100g: f.kcal_100g,
      protein_100g: f.protein_100g,
      carbs_100g: f.carbs_100g,
      fat_100g: f.fat_100g,
      min_g: min,
      typical_g: typical,
      max_g: max,
      unit_name: f.unit_name,
      unit_g: f.unit_g,
      fixed_g: null,
      source: f.source,
      source_ref: f.source_ref,
    };
  });
}

/** Totals of the day type's meals at their agreed portions. */
export function mealTotals(dt: Pick<DayType, 'meals'>) {
  return dt.meals.reduce(
    (t, f) => ({
      kcal: t.kcal + (f.kcal_100g * f.grams) / 100,
      protein_g: t.protein_g + (f.protein_100g * f.grams) / 100,
      carbs_g: t.carbs_g + (f.carbs_100g * f.grams) / 100,
      fat_g: t.fat_g + (f.fat_100g * f.grams) / 100,
    }),
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
}

/**
 * The day's target when it follows a day type: the agreed kcal, plus the difference
 * between the training actually logged that day and the training the day type assumed
 * (both after the eat-back setting). With no training logged, it's exactly as agreed.
 *
 * @param raw            the formula's target for the day (used for BMR and the floor flag)
 * @param loggedTraining what the day's logged sessions add (raw.training)
 * @param templateTraining what the day type's assumed sessions would add
 */
export function dayTypeTarget(
  dt: Pick<DayType, 'name' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'>,
  raw: DayTarget,
  hasLoggedSessions: boolean,
  templateTraining: number,
): DayTarget {
  const training = hasLoggedSessions ? Math.round(raw.training - templateTraining) : 0;
  const kcal = dt.kcal + training;
  return {
    ...raw,
    base: dt.kcal,
    training,
    kcal,
    ...dayTypeMacros(dt, kcal),
    flooredAtBmr: false,
    dayType: dt.name,
  };
}

/** Agreed protein and fat; carbs take any change in calories (as on training days). */
export function dayTypeMacros(dt: Pick<DayType, 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'>, kcal: number) {
  const carbs = Math.max(0, dt.carbs_g + (kcal - dt.kcal) / 4);
  return { proteinG: Math.round(dt.protein_g), carbsG: Math.round(carbs), fatG: Math.round(dt.fat_g) };
}
