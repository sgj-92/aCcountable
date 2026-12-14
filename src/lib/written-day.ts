/**
 * A day written out in your own words ("Breakfast: eggs, toast", "13:00 chicken wrap"), kept as
 * written for a diary-only day: each food becomes an entry with no calories, in the meal its line
 * names (or the one for its time, or the next one along), at the time it gives (or a usual time for that meal).
 */
import { parseClock } from './fasting';
import { slotForMinutes, type MealKey, type MealSlot } from './meals';

export interface WrittenMeal {
  meal: MealKey;
  /** Minutes after midnight. */
  minutes: number;
  foods: string[];
}

const ALIASES: Record<string, number | 'last'> = {
  breakfast: 0,
  brekkie: 0,
  morning: 0,
  lunch: 1,
  midday: 1,
  dinner: 2,
  tea: 2,
  supper: 2,
  evening: 2,
  snack: 'last',
  snacks: 'last',
};

/** The time a meal word usually means, when the line gives none. */
const WORD_MINUTES: Record<string, number> = {
  breakfast: 480,
  brekkie: 480,
  morning: 540,
  lunch: 750,
  midday: 720,
  dinner: 1110,
  tea: 1080,
  supper: 1170,
  evening: 1140,
};

/** "08:30", "8.30", "8am", "7:15pm" at the start of a line, as minutes; and the rest of the line. */
function leadingTime(line: string): { minutes: number | null; rest: string } {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b\s*[-–·:]?\s*/i.exec(line);
  if (!m || (!m[2] && !m[3])) return { minutes: null, rest: line };
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (m[3]) {
    const pm = m[3].toLowerCase() === 'pm';
    if (h < 1 || h > 12) return { minutes: null, rest: line };
    h = (h % 12) + (pm ? 12 : 0);
  }
  const minutes = parseClock(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
  return minutes == null ? { minutes: null, rest: line } : { minutes, rest: line.slice(m[0].length).trim() };
}

/** Which of your meals a label names ("Meal 2", "lunch", "Snacks"), or -1. */
function slotIndex(label: string, slots: MealSlot[]): number {
  const l = label.toLowerCase().trim();
  const exact = slots.findIndex((s) => s.label.toLowerCase() === l || s.key === l);
  if (exact >= 0) return exact;
  const alias = ALIASES[l];
  if (alias === 'last') return slots.length - 1;
  if (typeof alias === 'number') {
    const named = slots.findIndex((s) => s.label.toLowerCase().includes(l));
    return named >= 0 ? named : Math.min(alias, slots.length - 1);
  }
  return -1;
}

/** A usual time for each meal: the classic meals at their usual times, numbered meals spread 08:00–20:00. */
export function usualMinutes(slots: MealSlot[], index: number): number {
  const key = slots[index]?.key;
  const classic: Partial<Record<MealKey, number>> = { breakfast: 480, lunch: 750, dinner: 1110, snack: 930 };
  const label = slots[index]?.label.toLowerCase() ?? '';
  if (key && classic[key] != null && !/^meal \d/.test(label)) return classic[key]!;
  if (slots.length <= 1) return 720;
  return Math.round(480 + (index * 720) / (slots.length - 1));
}

export function parseWrittenDay(text: string, slots: MealSlot[]): WrittenMeal[] {
  if (!slots.length) return [];
  const out: WrittenMeal[] = [];
  let next = 0;
  for (const raw of text.split(/\n+/)) {
    let line = raw.replace(/^[\s•*\-–]+/, '').trim();
    if (!line) continue;
    const t = leadingTime(line);
    line = t.rest;
    const colon = line.indexOf(':');
    const label = colon > 0 && colon <= 30 ? line.slice(0, colon) : '';
    let idx = label ? slotIndex(label, slots) : -1;
    const rest = idx >= 0 ? line.slice(colon + 1) : line;
    // No meal named: the meal for the time given, else the next one along.
    if (idx < 0 && t.minutes != null) idx = slots.findIndex((s) => s.key === slotForMinutes(slots, t.minutes!));
    if (idx < 0) idx = Math.min(next, slots.length - 1);
    next = Math.min(idx + 1, slots.length - 1);
    const foods = rest
      .split(/\s*[,;+]\s*/)
      .map((f) => f.trim().replace(/\.$/, ''))
      .filter(Boolean)
      .map((f) => (f[0].toUpperCase() + f.slice(1)).slice(0, 200))
      .slice(0, 30);
    if (!foods.length) continue;
    const word = WORD_MINUTES[label.toLowerCase().trim()];
    out.push({ meal: slots[idx].key, minutes: t.minutes ?? word ?? usualMinutes(slots, idx), foods });
  }
  return out;
}
