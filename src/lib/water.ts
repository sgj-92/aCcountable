/** Water: a running total for each day, and your daily goal (see migration 20261228000000_water). */
import { supabase } from './supabase';

/** How much you've drunk on a day, in ml. */
export async function getWater(date: string): Promise<number> {
  const r = await supabase.from('water_logs').select('ml').eq('date', date).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data ? Number(r.data.ml) : 0;
}

/** Adds to a day's total (a negative amount takes some off, never below nothing); the new total. */
export async function addWater(date: string, ml: number): Promise<number> {
  const r = await supabase.rpc('add_water', { p_date: date, p_ml: Math.round(ml) });
  if (r.error) throw new Error(r.error.message);
  return Number(r.data ?? 0);
}

export async function setWaterTarget(userId: string, ml: number): Promise<void> {
  const r = await supabase.from('profiles').update({ water_target_ml: Math.round(ml) }).eq('id', userId);
  if (r.error) throw new Error(r.error.message);
}

/** "1.25 L" (or "750 ml" under a litre). */
export function litres(ml: number): string {
  if (ml < 1000) return `${Math.round(ml)} ml`;
  return `${(Math.round(ml / 50) * 50) / 1000} L`;
}
