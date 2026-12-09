/** Foods grouped as one ("Latte w/ oat milk"): how a meal's entries are shown, as single foods and groups. */
import type { FoodEntry } from './api';

export type FoodUnit =
  | { kind: 'food'; entry: FoodEntry }
  | { kind: 'group'; id: string; name: string; entries: FoodEntry[] };

/** A meal's entries in order, each group gathered where its first food is. A lone grouped food shows as a group too. */
export function foodUnits(items: FoodEntry[]): FoodUnit[] {
  const out: FoodUnit[] = [];
  const groups = new Map<string, Extract<FoodUnit, { kind: 'group' }>>();
  for (const e of items) {
    if (!e.group_id) {
      out.push({ kind: 'food', entry: e });
      continue;
    }
    let g = groups.get(e.group_id);
    if (!g) {
      g = { kind: 'group', id: e.group_id, name: e.group_name || 'Group', entries: [] };
      groups.set(e.group_id, g);
      out.push(g);
    }
    g.entries.push(e);
  }
  return out;
}

/** A unit's name: the food's, or the group's. */
export const unitName = (u: FoodUnit) => (u.kind === 'food' ? u.entry.name : u.name);

/** A name to start from when grouping: "Espresso + Barista oat milk". */
export function suggestGroupName(names: string[]): string {
  const short = names.map((n) => n.split(/\s*[(·,]\s*/)[0].trim()).filter(Boolean);
  return short.join(' + ').slice(0, 200);
}
