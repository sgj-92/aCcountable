/** Loading and saving your program, and giving upcoming days its day types. See ./program-logic. */
import { addDays } from './dates';
import { assignDayTypes, listAssignments, type DayType } from './day-types';
import { APPLY_AHEAD_DAYS, datesToApply, datesToReapply, programDayFor, type Program } from './program-logic';
import { supabase } from './supabase';

const COLUMNS = 'name,start_date,weeks,repeats,days,notes,applied_through';

function normalise(p: Program): Program {
  const days = Array.isArray(p.days) ? p.days.map((d) => (Array.isArray(d) ? d.filter((x) => typeof x === 'string') : [])) : [];
  while (days.length < p.weeks * 7) days.push([]);
  return { ...p, days: days.slice(0, p.weeks * 7) };
}

/** Your program, or null if you haven't set one (or the table isn't there yet). */
export async function getProgram(): Promise<Program | null> {
  const res = await supabase.from('programs').select(COLUMNS).maybeSingle();
  if (res.error || !res.data) return null;
  return normalise(res.data as unknown as Program);
}

async function write(p: Program): Promise<void> {
  const row = {
    name: p.name.trim().slice(0, 60) || 'My program',
    start_date: p.start_date,
    weeks: p.weeks,
    repeats: p.repeats,
    days: p.days,
    notes: p.notes,
    applied_through: p.applied_through,
  };
  const res = await supabase.from('programs').upsert(row, { onConflict: 'user_id' });
  if (res.error) throw new Error(res.error.message);
}

const byIds = (ids: string[], all: DayType[]) => ids.map((id) => all.find((d) => d.id === id)).filter((d): d is DayType => !!d);

/**
 * Saves the program. Upcoming days the old one set, and that you haven't changed, move to
 * the new one; then the days ahead are filled in.
 */
export async function saveProgram(next: Program, old: Program | null, dayTypes: DayType[], today: string): Promise<void> {
  let p: Program = { ...next, applied_through: old?.applied_through ?? null };
  if (old?.applied_through && old.applied_through >= today) {
    const assignments = await listAssignments(today, old.applied_through);
    for (const { date, ids } of datesToReapply(old, p, assignments, today)) {
      await assignDayTypes(date, byIds(ids, dayTypes), dayTypes, { source: 'program' });
    }
  }
  // Starting over (a new start date): fill the days ahead afresh.
  if (old && old.start_date !== p.start_date) p = { ...p, applied_through: addDays(today, -1) };
  await write(p);
  await applyProgram(p, dayTypes, today);
}

/** Removes the program. Days it already set keep their day types (you can change them on Today). */
export async function deleteProgram(): Promise<void> {
  const res = await supabase.from('programs').delete().not('start_date', 'is', null);
  if (res.error) throw new Error(res.error.message);
}

/**
 * Gives upcoming days (today to a week ahead) the program's day types where they have none
 * yet, once each. Returns whether anything changed.
 */
export async function applyProgram(p: Program, dayTypes: DayType[], today: string): Promise<boolean> {
  const last = addDays(today, APPLY_AHEAD_DAYS);
  if (p.applied_through && p.applied_through >= last) return false;
  const assignments = await listAssignments(today, last);
  const todo = datesToApply(p, assignments, today);
  for (const { date, ids } of todo) {
    const chosen = byIds(ids, dayTypes);
    if (chosen.length) await assignDayTypes(date, chosen, dayTypes, { source: 'program' });
  }
  const res = await supabase.from('programs').update({ applied_through: last }).not('start_date', 'is', null);
  if (res.error) throw new Error(res.error.message);
  return todo.length > 0;
}

/** The program's day types for a date (combined later), or [] if it says nothing. */
export function programIdsFor(p: Program | null, date: string): string[] {
  return p ? (programDayFor(p, date)?.ids ?? []) : [];
}
