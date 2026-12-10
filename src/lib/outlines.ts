/** The day's meals listed without amounts (see outline-logic.ts), stored per day. */
import { newGroupId } from './api';
import type { OutlineDraft } from './outline-logic';
import { supabase } from './supabase';

export interface MealOutline {
  id: string;
  date: string;
  position: number;
  name: string;
  foods: string[];
  eaten_at: number | null;
  /** The group its foods are logged into on Today. */
  group_id: string;
}

const COLUMNS = 'id, date, position, name, foods, eaten_at, group_id';

export async function listOutlines(date: string): Promise<MealOutline[]> {
  const { data, error } = await supabase
    .from('meal_outlines')
    .select(COLUMNS)
    .eq('date', date)
    .order('position')
    .order('created_at');
  if (error) {
    // Before the table exists (migration not applied yet), there are none.
    if (error.code === 'PGRST205' || error.code === '42P01') return [];
    throw new Error(error.message);
  }
  return (data as MealOutline[]).map((o) => ({ ...o, foods: o.foods ?? [] }));
}

export async function addOutlines(date: string, drafts: OutlineDraft[], startPosition: number): Promise<void> {
  if (!drafts.length) return;
  const { error } = await supabase.from('meal_outlines').insert(
    drafts.map((d, i) => ({
      date,
      position: startPosition + i,
      name: d.name,
      foods: d.foods,
      eaten_at: d.time,
      group_id: newGroupId(),
    })),
  );
  if (error) throw new Error(error.message);
}

export async function deleteOutline(id: string): Promise<void> {
  const { error } = await supabase.from('meal_outlines').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
