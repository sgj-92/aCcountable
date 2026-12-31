/**
 * The day as one picture to share: training, what was eaten (grouped by meal or by time) and
 * calories and macros against the day's targets. Pure, so the picture matches Today.
 */
import type { FoodEntry, TrainingSession } from './api';
import { formatClock } from './fasting';
import { foodUnits, unitName } from './food-groups';
import { eatenMinutes, type MealSlot } from './meals';
import { sumTotals } from './nutrition';

export interface ShareMeal {
  /** "08:15", or a meal's name (with its time when known: "Meal 1 · 08:15"). */
  title: string;
  kcal: number;
  foods: string[];
}

export interface ShareTraining {
  label: string;
  minutes: number;
  /** What it adds to the day's target (kcal). */
  kcal: number | null;
}

export interface ShareDaySummary {
  eaten: { kcal: number; protein: number; carbs: number; fat: number };
  target: { kcal: number; protein: number; carbs: number; fat: number };
  training: ShareTraining[];
  meals: ShareMeal[];
  foodCount: number;
}

/** "Espresso (double shot)" → "Espresso": a food's name without its details. */
export function shortFoodName(name: string): string {
  const cut = name.split(/\s*[(·]\s*/)[0].trim();
  return cut || name;
}

/** Food grouped as Today shows it: by meal, or (meals by time) by the hour it was eaten. */
export function shareMeals(food: FoodEntry[], slots: MealSlot[], byTime: boolean): ShareMeal[] {
  const sorted = [...food].sort((a, b) => (eatenMinutes(a) ?? 1e9) - (eatenMinutes(b) ?? 1e9));
  const groups = new Map<string, { first: number | null; label: string | null; items: FoodEntry[] }>();
  for (const f of sorted) {
    const m = eatenMinutes(f);
    const key = byTime ? (m == null ? 'unknown' : `h${Math.floor(m / 60)}`) : f.meal;
    const g = groups.get(key) ?? { first: m, label: byTime ? null : (slots.find((s) => s.key === f.meal)?.label ?? 'Other'), items: [] };
    g.items.push(f);
    groups.set(key, g);
  }
  const list = [...groups.entries()];
  // By meal: in the meals' order; by time: earliest first.
  if (!byTime) list.sort(([a], [b]) => slots.findIndex((s) => s.key === a) - slots.findIndex((s) => s.key === b));
  return list.map(([, g]) => ({
    title: g.label
      ? g.first != null
        ? `${g.label} · ${formatClock(g.first)}`
        : g.label
      : g.first != null
        ? formatClock(g.first)
        : 'Other',
    kcal: Math.round(g.items.reduce((t, f) => t + f.kcal, 0)),
    // A group shows as its name ("Latte w/ oat milk"), not each food in it.
    foods: foodUnits(g.items).map((u) => shortFoodName(unitName(u))),
  }));
}

export function shareDaySummary(opts: {
  food: FoodEntry[];
  sessions: TrainingSession[];
  slots: MealSlot[];
  byTime: boolean;
  target: { kcal: number; protein: number; carbs: number; fat: number };
  /** kcal each session adds to the target (null when unknown). */
  sessionKcal: (s: TrainingSession) => number | null;
  sessionName: (s: TrainingSession) => string;
}): ShareDaySummary {
  const t = sumTotals(opts.food);
  return {
    eaten: { kcal: Math.round(t.kcal), protein: t.proteinG, carbs: t.carbsG, fat: t.fatG },
    target: opts.target,
    training: opts.sessions.map((s) => ({
      label: s.missed ? `${opts.sessionName(s)} (didn’t happen)` : opts.sessionName(s),
      minutes: s.actual_duration_min ?? s.duration_min,
      kcal: s.missed ? null : opts.sessionKcal(s),
    })),
    meals: shareMeals(opts.food, opts.slots, opts.byTime),
    foodCount: opts.food.length,
  };
}

const n = (v: number) => Math.round(v).toLocaleString('en-GB');

/** The day as written ("As you wrote it"), one food or meal a line, blank lines dropped. */
export function writtenLines(written: string | null | undefined): string[] {
  return (written ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
}

/** "1.5 L of 2.5 L" style water, and steps with thousands separators. */
export function litresText(ml: number): string {
  return ml < 1000 ? `${Math.round(ml)} ml` : `${(Math.round(ml / 50) * 50) / 1000} L`;
}

/**
 * The same day as plain text for a message: reads well in iMessage, WhatsApp or an email, with
 * no markup that only some apps render. Adherence-neutral, like the picture.
 */
export function shareDayText(
  s: ShareDaySummary,
  opts: {
    dateLabel: string;
    title: string;
    note?: string | null;
    written?: string | null;
    water?: { ml: number; target: number } | null;
    steps?: number | null;
  },
): string {
  const { eaten, target } = s;
  const diff = Math.round(eaten.kcal - target.kcal);
  const vs = diff === 0 ? 'on target' : diff > 0 ? `${n(diff)} over` : `${n(-diff)} left`;
  const lines = [`${opts.dateLabel} · ${opts.title}`, ''];
  // With nothing counted, no row of zeros: the day as written (below) says it.
  if (s.foodCount) {
    lines.push(
      `🔥 ${n(eaten.kcal)} / ${n(target.kcal)} kcal (${vs})`,
      `Protein ${n(eaten.protein)} / ${n(target.protein)} g`,
      `Fat ${n(eaten.fat)} / ${n(target.fat)} g`,
      `Carbs ${n(eaten.carbs)} / ${n(target.carbs)} g`,
    );
    if (opts.note) lines.push(opts.note);
  }
  if (opts.water && opts.water.ml > 0) lines.push(`💧 Water ${litresText(opts.water.ml)} / ${litresText(opts.water.target)}`);
  if (opts.steps != null) lines.push(`👟 ${n(opts.steps)} steps`);
  if (lines.length === 2) lines.pop();
  lines.push('', '🏋️ Training');
  if (s.training.length) {
    for (const t of s.training) {
      lines.push(`• ${t.label} · ${n(t.minutes)} min${t.kcal != null && t.kcal > 0 ? ` (+${n(t.kcal)} kcal)` : ''}`);
    }
  } else {
    lines.push('• Rest day');
  }
  const written = writtenLines(opts.written);
  if (written.length) lines.push('', '📝 What I ate', ...written.map((l) => `• ${l}`));
  if (s.meals.length || !written.length) lines.push('', `🍽️ Food · ${s.foodCount} item${s.foodCount === 1 ? '' : 's'}`);
  if (s.meals.length) {
    for (const m of s.meals) lines.push(`• ${m.title} · ${n(m.kcal)} kcal`, `   ${m.foods.join(', ')}`);
  } else if (!written.length) {
    lines.push('• Nothing logged');
  }
  lines.push('', 'Tracked with aCcountable');
  return lines.join('\n');
}
