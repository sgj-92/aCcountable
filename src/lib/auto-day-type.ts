/**
 * Day types that follow the day's training: padel from Ledger (or logged here) makes it a
 * Padel day, padel and a gym session a Padel + Strength day. A day type you picked yourself
 * for that day stays. Past days are left alone.
 */
import type { TrainingSession } from './api';
import { assignDayTypes, DAY_TYPE_NOTE, type AssignmentSource, type DayType } from './day-types';
import { toLedgerType } from './ledger';
import type { Activity } from './nutrition';
import { supabase } from './supabase';

/** Activities that count as the same kind of training (run and cycle are both cardio). */
const family = (a: string): string => toLedgerType(a as Activity);

/**
 * The day types that best match the day's training: for each session in turn, the day type
 * that covers the most of the remaining sessions with the fewest extra (then the fewest
 * sessions, then your order). Sessions no day type covers are left out.
 */
export function dayTypesForTraining(activities: string[], dayTypes: DayType[]): DayType[] {
  const left = activities.map(family);
  const chosen: DayType[] = [];
  const training = dayTypes.filter((d) => d.sessions.length > 0);
  while (left.length) {
    const f = left[0];
    let best: { d: DayType; covered: string[]; score: number } | null = null;
    for (const d of training) {
      if (chosen.includes(d) || !d.sessions.some((s) => family(s.activity) === f)) continue;
      const pool = [...left];
      const covered: string[] = [];
      for (const s of d.sessions) {
        const i = pool.indexOf(family(s.activity));
        if (i >= 0) covered.push(...pool.splice(i, 1));
      }
      const score = covered.length * 2 - (d.sessions.length - covered.length);
      if (!best || score > best.score || (score === best.score && d.sessions.length < best.d.sessions.length)) best = { d, covered, score };
    }
    if (!best) {
      left.shift();
      continue;
    }
    chosen.push(best.d);
    for (const c of best.covered) left.splice(left.indexOf(c), 1);
  }
  return chosen;
}

export interface Assigned {
  ids: string[];
  /** Who set them; null when the day has none. */
  source: AssignmentSource | null;
}

/**
 * The day types the day should switch to, or null to leave it. Training on the day picks them,
 * unless you picked the day's yourself. With no training, a day set from training goes back to
 * your rest day type (or none); a day your program set, or one with nothing set, stays.
 * `keepPlan`: a day with nothing set keeps foods you'd planned yourself.
 */
export function autoDayTypes(i: {
  date: string;
  today: string;
  sessions: Pick<TrainingSession, 'date' | 'activity' | 'notes'>[];
  assigned: Assigned;
  dayTypes: DayType[];
  hasPlannedFoods: boolean;
}): { chosen: DayType[]; keepPlan: boolean } | null {
  if (i.date < i.today || i.assigned.source === 'manual') return null;
  if (!i.dayTypes.some((d) => d.sessions.length > 0)) return null;
  const acts = i.sessions.filter((s) => s.date === i.date && s.notes !== DAY_TYPE_NOTE).map((s) => s.activity);
  let chosen: DayType[];
  if (acts.length) {
    chosen = dayTypesForTraining(acts, i.dayTypes);
    if (!chosen.length) return null;
  } else {
    if (i.assigned.source !== 'training') return null;
    const rest = i.dayTypes.find((d) => d.sessions.length === 0);
    chosen = rest ? [rest] : [];
  }
  const same = chosen.length === i.assigned.ids.length && chosen.every((d, n) => d.id === i.assigned.ids[n]);
  if (same) return null;
  return { chosen, keepPlan: i.assigned.source == null && i.hasPlannedFoods };
}

/** Who set the date's day types; null if the table predates sources (then nothing changes). */
async function assignedOn(date: string): Promise<Assigned | null> {
  const res = await supabase.from('day_assignments').select('day_type_id,position,source').eq('date', date);
  if (res.error) return null;
  const rows = [...(res.data ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const sources = rows.map((r) => r.source as AssignmentSource);
  const source = !rows.length ? null : sources.includes('manual') ? 'manual' : sources.includes('program') ? 'program' : 'training';
  return { ids: rows.map((r) => r.day_type_id as string), source };
}

/** Makes the date's day types follow its training. Returns whether anything changed. */
export async function syncDayTypeWithTraining(
  date: string,
  today: string,
  sessions: TrainingSession[],
  dayTypes: DayType[],
  hasPlannedFoods: boolean,
): Promise<boolean> {
  if (date < today || !dayTypes.length) return false;
  const assigned = await assignedOn(date);
  if (!assigned) return false;
  const next = autoDayTypes({ date, today, sessions, assigned, dayTypes, hasPlannedFoods });
  if (!next) return false;
  await assignDayTypes(date, next.chosen, dayTypes, { source: 'training', keepPlan: next.keepPlan });
  return true;
}
