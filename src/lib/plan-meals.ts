/**
 * A day's planned meals as groups: the name and time each was planned with, e.g. a line of
 * Ledger's Food Plan ("08:00 Breakfast: 3 eggs, toast"). The foods are the plan items with the
 * same meal. Written by the Ledger sync (docs/ledger-sync.md); read here.
 */
import type { Meal } from './api';
import { supabase } from './supabase';

export interface PlanMeal {
  date: string;
  meal: Meal;
  name: string;
  /** Minutes after midnight, or null if no time was planned. */
  minutes: number | null;
  /** The Ledger Food Plan line it came from. */
  ledger_line_id: string | null;
}

/** The day's planned meal groups; [] before the table exists. */
export async function listPlanMeals(date: string): Promise<PlanMeal[]> {
  const res = await supabase.from('plan_meals').select('date,meal,name,minutes,ledger_line_id').eq('date', date);
  if (res.error) return [];
  return (res.data ?? []).map((r) => ({ ...(r as PlanMeal), minutes: r.minutes == null ? null : Number(r.minutes) }));
}

/** Whether the day's plan is Ledger's Food Plan (so a day type doesn't replace it). */
export async function hasLedgerPlan(date: string): Promise<boolean> {
  const res = await supabase.from('plan_meals').select('meal', { count: 'exact', head: true }).eq('date', date).not('ledger_line_id', 'is', null);
  return !res.error && (res.count ?? 0) > 0;
}
