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
  // Foods dragged into place first, by position (a group by its first placed food); the rest as logged.
  const pos = (u: FoodUnit) => {
    const ps = (u.kind === 'food' ? [u.entry] : u.entries).map((e) => e.position).filter((p): p is number => p != null);
    return ps.length ? Math.min(...ps) : Infinity;
  };
  return out.map((u, i) => ({ u, i, p: pos(u) })).sort((a, b) => a.p - b.p || a.i - b.i).map((x) => x.u);
}

/** Moves one item in a list (a drag from one place to another). */
export function moveKey<T>(keys: T[], from: number, to: number): T[] {
  const out = keys.slice();
  const [k] = out.splice(from, 1);
  out.splice(to, 0, k);
  return out;
}

/** A unit's key: the food's id, or the group's. */
export const unitKey = (u: FoodUnit) => (u.kind === 'food' ? u.entry.id : u.id);

/** A unit's name: the food's, or the group's. */
export const unitName = (u: FoodUnit) => (u.kind === 'food' ? u.entry.name : u.name);

/** A name to start from when grouping: "Espresso + Barista oat milk". */
export function suggestGroupName(names: string[]): string {
  const short = names.map((n) => n.split(/\s*[(·,]\s*/)[0].trim()).filter(Boolean);
  return short.join(' + ').slice(0, 200);
}
