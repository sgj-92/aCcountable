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
  /** The category it's filed under; null = worked out from the name (see `guessCategory`). */
  category?: string | null;
}

export type NewPantryItem = Omit<PantryItem, 'id'>;

const COLUMNS = 'id,name,kcal_100g,protein_100g,carbs_100g,fat_100g,portion_g,unit_name,unit_g,meals,source,source_ref,category';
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
    category: r.category ?? null,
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

// ───────────── categories ─────────────

export const DEFAULT_CATEGORIES = ['Foods', 'Drinks', 'Snacks'] as const;
export const MAX_CATEGORIES = 30;

const DRINK =
  /\b(water|coffee|latte|cappuccino|americano|espresso|macchiato|mocha|flat white|cortado|tea|chai|matcha|hot chocolate|cocoa|juice|smoothie|shake|milkshake|milk|cola|coke|pepsi|lemonade|soda|squash|cordial|tonic|beer|lager|ale|stout|cider|wine|prosecco|champagne|gin|vodka|rum|whisky|whiskey|tequila|kombucha|kefir|drink|red bull|monster|lucozade|electrolytes?)\b/g;
const SNACK =
  /\b(bars?|crisps|chocolate|biscuits?|cookies?|nuts|almonds|cashews|peanuts|pistachios|popcorn|pretzels?|crackers?|rice cakes?|muffins?|flapjacks?|sweets|gummies|jelly|haribo|cakes?|brownies?|doughnuts?|donuts?|protein balls?|trail mix|jerky|snacks?|kitkat|twix|wafers?)\b/g;

/** Where in `text` the last match of `re` ends, or -1. */
function lastMatch(re: RegExp, text: string): number {
  let end = -1;
  for (const m of text.matchAll(re)) end = (m.index ?? 0) + m[0].length;
  return end;
}

/**
 * Foods, Drinks or Snacks from a food's name. Only the food itself counts, not what it's
 * "with" or its brand, and the last word wins: "chocolate milk" is a drink, "milk chocolate" a snack.
 */
export function guessCategory(name: string): (typeof DEFAULT_CATEGORIES)[number] {
  const head = name.toLowerCase().split(/ · | with | w\/|\(|,| in | on /)[0];
  const drink = lastMatch(DRINK, head);
  const snack = lastMatch(SNACK, head);
  if (drink < 0 && snack < 0) return 'Foods';
  return drink > snack ? 'Drinks' : 'Snacks';
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Tidies a category name; null when it's empty. */
export function cleanCategory(name: string): string | null {
  const t = name.replace(/\s+/g, ' ').trim().slice(0, 40);
  return t ? t[0].toUpperCase() + t.slice(1) : null;
}

/**
 * The categories to show, in order: the saved list (or the standard three), then any a food is
 * filed under that the list doesn't have. Case doesn't matter; each appears once.
 */
export function pantryCategories(saved: string[] | null | undefined, items: Pick<PantryItem, 'category'>[] = []): string[] {
  const out: string[] = [];
  for (const c of [...(saved?.length ? saved : DEFAULT_CATEGORIES), ...items.map((i) => i.category ?? '')]) {
    const t = cleanCategory(c);
    if (t && !out.some((o) => same(o, t))) out.push(t);
  }
  return out.length ? out : [...DEFAULT_CATEGORIES];
}

/** The category a food shows under: its own, else the guess from its name, else the first one. */
export function categoryOf(item: Pick<PantryItem, 'name' | 'category'>, categories: string[]): string {
  const own = item.category ? categories.find((c) => same(c, item.category!)) : undefined;
  if (own) return own;
  const guess = guessCategory(item.name);
  return categories.find((c) => same(c, guess)) ?? categories[0];
}

/** True when `name` matches every word of the search, in any order. */
export function matchesSearch(name: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const n = name.toLowerCase();
  return words.every((w) => n.includes(w));
}

/** Foods grouped by category, in category order, each food once. Empty categories are kept. */
export function groupPantry<T extends Pick<PantryItem, 'name' | 'category'>>(
  items: T[],
  categories: string[],
): { name: string; rows: T[] }[] {
  const groups = categories.map((name) => ({ name, rows: [] as T[] }));
  for (const item of items) {
    const name = categoryOf(item, categories);
    groups.find((g) => g.name === name)!.rows.push(item);
  }
  return groups;
}

/** Saves the category list on the profile. */
export async function savePantryCategories(profileId: string, categories: string[]): Promise<void> {
  const res = await supabase.from('profiles').update({ pantry_categories: categories }).eq('id', profileId);
  if (res.error) throw new Error(res.error.message);
}

/** Files these foods under `category` (null = back to the guess from their name). */
export async function setPantryCategory(ids: string[], category: string | null): Promise<void> {
  if (ids.length === 0) return;
  const res = await supabase.from('pantry_items').update({ category }).in('id', ids);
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
 * A group from your diary ("Protein Shake": milk, whey, fruit…) as one pantry food: everything in
 * it added up, kept as 1 serving. The serving weighs what the foods weighed when they all were.
 */
export function pantryFromGroup(
  name: string,
  entries: Parameters<typeof pantryFromEntry>[0][],
): NewPantryItem | null {
  if (entries.length === 0) return null;
  const total = (k: 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g') => entries.reduce((s, e) => s + Math.max(0, Number(e[k]) || 0), 0);
  const weighed = entries.every((e) => e.grams != null && Number(e.grams) > 0);
  const sources = new Set(entries.map((e) => e.source));
  const item = pantryFromEntry({
    name: name.trim() || entries[0].name,
    meal: entries[0].meal,
    kcal: total('kcal'),
    protein_g: total('protein_g'),
    carbs_g: total('carbs_g'),
    fat_g: total('fat_g'),
    grams: weighed ? entries.reduce((s, e) => s + Number(e.grams), 0) : null,
    source: sources.size === 1 && sources.has('photo') ? 'photo' : 'manual',
    source_ref: null,
  });
  return item && { ...item, unit_name: 'serving', unit_g: item.portion_g };
}

/**
 * Diary foods as the pantry foods they'd become: a group from the diary (two or more of its foods
 * picked together) stays one food named after it; everything else is a food of its own.
 * With `groupName`, all the foods are that one group.
 */
export function pantryClusters<E extends { id: string; name: string; group_id?: string | null; group_name?: string | null }>(
  entries: E[],
  groupName?: string | null,
): { key: string; name: string; entries: E[]; group: boolean }[] {
  if (groupName && entries.length) return [{ key: `group:${entries[0].group_id ?? entries[0].id}`, name: groupName, entries, group: true }];
  const out: { key: string; name: string; entries: E[]; group: boolean }[] = [];
  for (const e of entries) {
    const same = e.group_id ? out.find((c) => c.key === `group:${e.group_id}`) : undefined;
    if (same) same.entries.push(e);
    else if (e.group_id) out.push({ key: `group:${e.group_id}`, name: e.group_name?.trim() || e.name, entries: [e], group: true });
    else out.push({ key: e.id, name: e.name, entries: [e], group: false });
  }
  // One food picked out of a group is just that food.
  return out.map((c) => (c.group && c.entries.length < 2 ? { key: c.entries[0].id, name: c.entries[0].name, entries: c.entries, group: false } : c));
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
