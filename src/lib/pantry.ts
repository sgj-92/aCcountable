/**
 * The pantry: the foods someone eats as part of their diet, each with nutrition
 * per 100 g, the portion they usually have and the meals they usually have it at.
 */
import type { FoodEntry, Meal } from './api';
import { countLabel, type FoodResult } from './foods';
import type { PlanItem } from './plans';
import { supabase } from './supabase';

export interface PantryItem {
  id: string;
  name: string;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  portion_g: number;
  unit_name: string | null;
  unit_g: number | null;
  meals: Meal[];
  source: 'ai' | 'usda' | 'off' | 'manual';
  source_ref: string | null;
}

export type NewPantryItem = Omit<PantryItem, 'id'>;

const COLUMNS = 'id,name,kcal_100g,protein_100g,carbs_100g,fat_100g,portion_g,unit_name,unit_g,meals,source,source_ref';
const num = (v: unknown) => (v == null ? null : Number(v));
const round1 = (n: number) => Math.round(n * 10) / 10;

function normalise(r: PantryItem): PantryItem {
  return {
    ...r,
    kcal_100g: Number(r.kcal_100g),
    protein_100g: Number(r.protein_100g),
    carbs_100g: Number(r.carbs_100g),
    fat_100g: Number(r.fat_100g),
    portion_g: Number(r.portion_g),
    unit_g: num(r.unit_g),
    meals: (r.meals ?? []) as Meal[],
  };
}

/** Raised when the pantry table hasn't been created yet (migration not applied). */
export class PantryMissingError extends Error {}

export async function listPantry(): Promise<PantryItem[]> {
  const res = await supabase.from('pantry_items').select(COLUMNS).order('name');
  if (res.error) {
    if (/pantry_items/.test(res.error.message) && /exist|schema cache/i.test(res.error.message))
      throw new PantryMissingError('The pantry isn’t set up in your database yet.');
    throw new Error(res.error.message);
  }
  return (res.data as unknown as PantryItem[]).map(normalise);
}

export async function getPantryItem(id: string): Promise<PantryItem> {
  const res = await supabase.from('pantry_items').select(COLUMNS).eq('id', id).single();
  if (res.error) throw new Error(res.error.message);
  return normalise(res.data as unknown as PantryItem);
}

/** Adds foods; a food with the same name replaces the saved one. */
export async function savePantryItems(items: NewPantryItem[]): Promise<void> {
  if (items.length === 0) return;
  const res = await supabase.from('pantry_items').upsert(items, { onConflict: 'user_id,name' });
  if (res.error) throw new Error(res.error.message);
}

export async function updatePantryItem(id: string, patch: Partial<NewPantryItem>): Promise<void> {
  const res = await supabase.from('pantry_items').update(patch).eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

export async function deletePantryItem(id: string): Promise<void> {
  const res = await supabase.from('pantry_items').delete().eq('id', id);
  if (res.error) throw new Error(res.error.message);
}

/** "2 eggs · 100 g" or "250 g". */
export function portionLabel(p: Pick<PantryItem, 'unit_name' | 'unit_g'>, grams: number): string {
  if (p.unit_name && p.unit_g) return `${countLabel(grams / p.unit_g, p.unit_name)} · ${Math.round(grams)} g`;
  return `${Math.round(grams)} g`;
}

export const portionKcal = (p: Pick<PantryItem, 'kcal_100g'>, grams: number) => Math.round((p.kcal_100g * grams) / 100);

/** A pantry food as a search result, so Add food can weigh or log it. */
export function pantryToFood(p: PantryItem): FoodResult {
  const unit = p.unit_name && p.unit_g ? { name: p.unit_name, grams: p.unit_g } : undefined;
  const servings: FoodResult['servings'] = [{ label: `Usual · ${portionLabel(p, p.portion_g)}`, grams: p.portion_g }];
  if (unit && Math.abs(unit.grams - p.portion_g) > 0.5) servings.push({ label: `1 ${unit.name}`, grams: unit.grams });
  return {
    id: `pantry:${p.id}`,
    // Logged with the pantry's own source so database foods keep their reference.
    source: p.source === 'usda' || p.source === 'off' ? p.source : 'ai',
    ref: p.source_ref ?? '',
    name: p.name,
    brand: null,
    detail: 'Pantry',
    per100g: { kcal: p.kcal_100g, protein_g: p.protein_100g, carbs_g: p.carbs_100g, fat_g: p.fat_100g },
    servings,
    incomplete: false,
    unit,
    pantryId: p.id,
  };
}

/** Adds pantry foods to a day's plan, each at its usual meal (or `fallbackMeal`). */
export async function addPantryToPlan(items: PantryItem[], date: string, startPosition: number, fallbackMeal: Meal) {
  const rows = items.map((p, n) => pantryToPlanRow(p, date, p.meals[0] ?? fallbackMeal, startPosition + n));
  const res = await supabase.from('plan_items').insert(rows);
  if (res.error) throw new Error(res.error.message);
}

/** Saves a food from search / AI / the weigh step to the pantry at the given portion. */
export function pantryFromFood(
  f: FoodResult,
  grams: number,
  meal: Meal | null,
  source?: FoodEntry['source'],
): NewPantryItem {
  return {
    name: (f.brand ? `${f.name} · ${f.brand}` : f.name).slice(0, 200),
    kcal_100g: round1(Math.min(950, f.per100g.kcal)),
    protein_100g: round1(Math.min(100, f.per100g.protein_g)),
    carbs_100g: round1(Math.min(100, f.per100g.carbs_g)),
    fat_100g: round1(Math.min(100, f.per100g.fat_g)),
    portion_g: round1(Math.max(1, grams)),
    unit_name: f.unit?.name ?? null,
    unit_g: f.unit?.grams ?? null,
    meals: meal ? [meal] : [],
    source: f.source === 'ai' ? (source === 'usda' || source === 'off' ? source : 'ai') : f.source,
    source_ref: f.source === 'ai' ? null : f.ref || null,
  };
}

/**
 * A food from your diary as a pantry food, its amount as the usual portion at that meal. Weighed
 * foods keep their weight; one logged without a weight becomes "1 serving". Null when there's no
 * nutrition to save (a food kept as written on a diary day).
 */
export function pantryFromEntry(e: Pick<FoodEntry, 'name' | 'meal' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'grams' | 'source' | 'source_ref'>): NewPantryItem | null {
  const kcal = Math.max(0, Number(e.kcal) || 0);
  const p = Math.max(0, Number(e.protein_g) || 0);
  const c = Math.max(0, Number(e.carbs_g) || 0);
  const f = Math.max(0, Number(e.fat_g) || 0);
  if (kcal <= 0 && p + c + f <= 0) return null;
  const weighed = e.grams != null && Number(e.grams) > 0;
  // Without a weight, one serving counts as at least 100 g, more if it wouldn't fit per 100 g.
  const grams = weighed ? Number(e.grams) : Math.max(100, Math.ceil(kcal / 9.5), Math.ceil(p + c + f));
  const per = (v: number, max: number) => round1(Math.min(max, (v * 100) / grams));
  return {
    name: e.name.trim().slice(0, 200),
    kcal_100g: per(kcal, 950),
    protein_100g: per(p, 100),
    carbs_100g: per(c, 100),
    fat_100g: per(f, 100),
    portion_g: round1(Math.min(5000, Math.max(1, grams))),
    unit_name: weighed ? null : 'serving',
    unit_g: weighed ? null : round1(Math.min(5000, grams)),
    meals: [e.meal],
    source: e.source === 'usda' || e.source === 'off' ? e.source : e.source === 'photo' ? 'ai' : 'manual',
    source_ref: e.source === 'usda' || e.source === 'off' ? (e.source_ref?.slice(0, 64) ?? null) : null,
  };
}

/**
 * Saves foods to the pantry. A food already there (same name, any case) is updated, keeping the
 * meals it was saved for; the same food twice in one go is saved once.
 */
export async function savePantryDrafts(items: NewPantryItem[]): Promise<{ added: number; updated: number }> {
  const byName = new Map<string, NewPantryItem>();
  for (const item of items) {
    const key = item.name.toLowerCase();
    const prev = byName.get(key);
    byName.set(key, prev ? { ...item, meals: [...new Set([...prev.meals, ...item.meals])] } : item);
  }
  if (byName.size === 0) return { added: 0, updated: 0 };
  const existing = new Map((await listPantry()).map((p) => [p.name.toLowerCase(), p]));
  let updated = 0;
  const rows = [...byName.values()].map((item) => {
    const old = existing.get(item.name.toLowerCase());
    if (!old) return item;
    updated++;
    return { ...item, name: old.name, meals: [...new Set([...old.meals, ...item.meals])] };
  });
  await savePantryItems(rows);
  return { added: rows.length - updated, updated };
}

/** Diary foods straight to the pantry as logged. Returns how many were added, updated and skipped (no nutrition). */
export async function saveEntriesToPantry(
  entries: Parameters<typeof pantryFromEntry>[0][],
): Promise<{ added: number; updated: number; skipped: number }> {
  const items = entries.map((e) => pantryFromEntry(e));
  const kept = items.filter((i): i is NewPantryItem => i != null);
  return { ...(await savePantryDrafts(kept)), skipped: items.length - kept.length };
}

/** "Added Porridge to your pantry." / "Added 2 foods to your pantry, updated 1 already there." */
export function pantrySavedMessage(r: { added: number; updated: number; skipped: number }, onlyName?: string): string {
  const foods = (n: number) => (onlyName && n === 1 ? onlyName : `${n} food${n === 1 ? '' : 's'}`);
  if (!r.added && !r.updated) return 'Nothing to save: no calories logged for that.';
  const parts: string[] = [];
  if (r.added) parts.push(`added ${foods(r.added)} to your pantry`);
  if (r.updated) parts.push(`updated ${foods(r.updated)} already in your pantry`);
  const msg = parts.join(', ');
  const left = r.skipped ? ` (${r.skipped} without calories left out)` : '';
  return `${msg[0].toUpperCase()}${msg.slice(1)}${left}.`;
}

/**
 * A pantry food as a plan item: the solver may pick between half and one and a
 * half times the usual portion (whole units for countable foods).
 */
export function pantryToPlanRow(
  p: PantryItem,
  date: string,
  meal: Meal,
  position: number,
): Omit<PlanItem, 'id' | 'logged_entry_id'> {
  const unit = p.unit_name && p.unit_g ? p.unit_g : null;
  const snap = (g: number) => (unit ? Math.max(unit, Math.round(g / unit) * unit) : round1(g));
  const typical = snap(p.portion_g);
  const min = unit ? Math.min(typical, snap(p.portion_g * 0.5)) : round1(p.portion_g * 0.5);
  const max = Math.min(5000, Math.max(typical, snap(p.portion_g * 1.5)));
  return {
    date,
    meal,
    position,
    name: p.name,
    kcal_100g: p.kcal_100g,
    protein_100g: p.protein_100g,
    carbs_100g: p.carbs_100g,
    fat_100g: p.fat_100g,
    min_g: min,
    typical_g: typical,
    max_g: max,
    unit_name: p.unit_name,
    unit_g: p.unit_g,
    fixed_g: null,
    source: p.source,
    source_ref: p.source_ref,
  };
}
