/**
 * Listing the day's meals without amounts: "Lunch: chicken, rice, broccoli" becomes a meal
 * called Lunch with three foods to fill in as they're eaten. Pure, for tests.
 */
import { parseClock } from './fasting';

export interface OutlineDraft {
  name: string;
  foods: string[];
  /** Minutes after midnight, when the line starts with a time ("12:30 Lunch: …"). */
  time: number | null;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** One meal per line. "Label: a, b and c" (the label names it) or just "a, b & c" (the foods do). */
export function parseOutline(text: string): OutlineDraft[] {
  const out: OutlineDraft[] = [];
  for (const raw of text.split(/\n+/)) {
    let line = raw.replace(/^[\s•*\-–]+/, '').trim();
    if (!line) continue;
    let time: number | null = null;
    const t = /^(\d{1,2}[:.]\d{2})\s*[-–·:]?\s*/.exec(line);
    if (t) {
      time = parseClock(t[1].replace('.', ':'));
      if (time != null) line = line.slice(t[0].length).trim();
    }
    const colon = line.indexOf(':');
    const label = colon > 0 ? line.slice(0, colon).trim() : '';
    const rest = colon > 0 ? line.slice(colon + 1).trim() : line;
    const foods = rest
      .split(/\s*(?:,|\+|&|\band\b|\bwith\b|\bw\/)\s*/i)
      .map((f) => f.trim())
      .filter((f) => f.length > 0)
      .slice(0, 30)
      .map((f) => f.slice(0, 80));
    const name = (label || cap(rest) || (time != null ? 'Meal' : '')).slice(0, 200);
    if (!name) continue;
    out.push({ name, foods: label ? foods : foods.length > 1 ? foods : [], time });
  }
  return out;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

/**
 * Which listed foods have been logged into the meal: a logged food counts for a listed one when
 * they share a word ("Chicken breast, grilled" for "chicken"), each logged food once.
 */
export function foodsLeft(listed: string[], logged: { name: string }[]): string[] {
  const free = logged.map((f) => new Set(words(f.name)));
  return listed.filter((item) => {
    const want = words(item);
    const i = free.findIndex((ws) => want.some((w) => ws.has(w) || [...ws].some((x) => x.startsWith(w) || w.startsWith(x))));
    if (i === -1) return true;
    free.splice(i, 1);
    return false;
  });
}
