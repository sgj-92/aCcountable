/** The checklist on the home-screen widget, and ticks made on it (no app imports: the widget file uses it). */
import type { WidgetCheck } from '@/widgets/types';

import type { DayItem } from './checklist-logic';

/** Today's checklist for the widget: daily and some-days items, then weekly ones; at most 8. */
export function checklistForWidget(items: DayItem[]): WidgetCheck[] {
  const order = (d: DayItem) => (d.item.cadence === 'weekly' ? 1 : 0);
  return [...items]
    .sort((a, b) => order(a) - order(b))
    .slice(0, 8)
    .map((d) => ({ k: d.ref, t: d.item.title, d: d.done }));
}

/** Ticks made on the widget: the last state asked for each item, with what it identifies. */
export function widgetTicks(ops: string[]): { coachId: string; itemId: string; period: string; done: boolean; ref: string }[] {
  const last = new Map<string, boolean>();
  for (const op of ops) {
    const bar = op.lastIndexOf('|');
    if (bar < 0) continue;
    last.set(op.slice(0, bar), op.slice(bar + 1) === '1');
  }
  const out: { coachId: string; itemId: string; period: string; done: boolean; ref: string }[] = [];
  for (const [ref, done] of last) {
    const m = /^acc:check:([^:]+):([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(ref);
    if (m) out.push({ coachId: m[1], itemId: m[2], period: m[3], done, ref });
  }
  return out;
}

/** The widget's items with its own ticks applied (so a refresh doesn't undo them before they're saved). */
export function applyWidgetTicks(list: WidgetCheck[], ops: string[]): WidgetCheck[] {
  const ticks = new Map(widgetTicks(ops).map((t) => [t.ref, t.done]));
  return list.map((i) => (ticks.has(i.k) ? { k: i.k, t: i.t, d: ticks.get(i.k)! } : i));
}
