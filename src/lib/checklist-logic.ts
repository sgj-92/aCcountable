/**
 * A coach's checklist for someone, worked out for one day: the daily items, ticked off for that
 * day, and the weekly ones, ticked off once in the week (Monday to Sunday).
 */
import { startOfWeek } from './dates';

export type Cadence = 'daily' | 'weekly';
export interface ChecklistItem {
  id: string;
  title: string;
  cadence: Cadence;
}
export interface CoachChecklist {
  owner_id: string;
  coach_id: string;
  expectations: string | null;
  items: ChecklistItem[];
  coach_name: string | null;
  updated_at: string;
}
export interface ChecklistTick {
  coach_id: string;
  item_id: string;
  period: string;
}
export interface DayItem {
  coachId: string;
  coachName: string;
  item: ChecklistItem;
  /** The day for a daily item, the week's Monday for a weekly one. */
  period: string;
  done: boolean;
  /** Its id in the Ledger sync. */
  ref: string;
}

/** The day (daily) or week (weekly, by its Monday) an item's tick belongs to. */
export const periodFor = (cadence: Cadence, date: string) => (cadence === 'weekly' ? startOfWeek(date) : date);

export const checklistRef = (coachId: string, itemId: string, period: string) => `acc:check:${coachId}:${itemId}:${period}`;

/** Every coach's items for a day, daily first, each with whether it's done. */
export function dayChecklist(lists: CoachChecklist[], ticks: ChecklistTick[], date: string): DayItem[] {
  const done = new Set(ticks.map((t) => `${t.coach_id}|${t.item_id}|${t.period}`));
  const out: DayItem[] = [];
  for (const cadence of ['daily', 'weekly'] as const) {
    for (const l of lists) {
      for (const item of l.items ?? []) {
        if (item.cadence !== cadence) continue;
        const period = periodFor(cadence, date);
        out.push({
          coachId: l.coach_id,
          coachName: l.coach_name || 'Your coach',
          item,
          period,
          done: done.has(`${l.coach_id}|${item.id}|${period}`),
          ref: checklistRef(l.coach_id, item.id, period),
        });
      }
    }
  }
  return out;
}

/** "2 of 3 done today · 1 of 2 this week". */
export function checklistSummary(items: DayItem[]): string {
  const part = (c: Cadence, when: string) => {
    const of = items.filter((i) => i.item.cadence === c);
    return of.length ? `${of.filter((i) => i.done).length} of ${of.length} ${when}` : null;
  };
  return [part('daily', 'today'), part('weekly', 'this week')].filter(Boolean).join(' · ');
}

/** A short id for a new item. */
export function newItemId(): string {
  return Math.random().toString(36).slice(2, 10);
}
