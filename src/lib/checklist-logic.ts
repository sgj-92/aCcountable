/**
 * A coach's checklist for someone, worked out for one day: the daily items, ticked off for that
 * day; the "some days" ones (a number of days a week), ticked off on the days they're done and
 * counted over the week; and the weekly ones, ticked off once in the week (Monday to Sunday).
 */
import { addDays, startOfWeek } from './dates';

export type Cadence = 'daily' | 'days' | 'weekly';
export interface ChecklistItem {
  id: string;
  title: string;
  cadence: Cadence;
  /** For "days": how many days a week (2–6). */
  days?: number;
}

/** Days a week for an item: every day 7, once a week 1. */
export const daysPerWeek = (i: ChecklistItem) => (i.cadence === 'daily' ? 7 : i.cadence === 'weekly' ? 1 : Math.min(6, Math.max(2, i.days ?? 3)));

/** "Every day", "3 days a week", "Once a week". */
export const cadenceLabel = (i: ChecklistItem) =>
  i.cadence === 'daily' ? 'Every day' : i.cadence === 'weekly' ? 'Once a week' : `${daysPerWeek(i)} days a week`;

/** The week's seven days, Monday first. */
export const weekDates = (date: string) => Array.from({ length: 7 }, (_, n) => addDays(startOfWeek(date), n));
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
  /** For "days" items: days ticked this week (including this one if done), and the aim. */
  weekDone?: number;
  perWeek?: number;
}

/** The day (daily, some days) or week (weekly, by its Monday) an item's tick belongs to. */
export const periodFor = (cadence: Cadence, date: string) => (cadence === 'weekly' ? startOfWeek(date) : date);

export const checklistRef = (coachId: string, itemId: string, period: string) => `acc:check:${coachId}:${itemId}:${period}`;

/**
 * Every coach's items for a day (daily, then some days, then weekly), each with whether it's done.
 * Pass the whole week's ticks so "some days" items can be counted.
 */
export function dayChecklist(lists: CoachChecklist[], ticks: ChecklistTick[], date: string): DayItem[] {
  const done = new Set(ticks.map((t) => `${t.coach_id}|${t.item_id}|${t.period}`));
  const week = weekDates(date);
  const out: DayItem[] = [];
  for (const cadence of ['daily', 'days', 'weekly'] as const) {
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
          ...(cadence === 'days'
            ? { weekDone: week.filter((d) => done.has(`${l.coach_id}|${item.id}|${d}`)).length, perWeek: daysPerWeek(item) }
            : {}),
        });
      }
    }
  }
  return out;
}

/** Whether an item has met its aim: today for daily, the week for the others. */
export const metAim = (d: DayItem) => (d.item.cadence === 'days' ? (d.weekDone ?? 0) >= (d.perWeek ?? 1) : d.done);

/** "1 of 2 today · 1 of 2 this week" (daily items today; some-days and weekly ones over the week). */
export function checklistSummary(items: DayItem[]): string {
  const daily = items.filter((i) => i.item.cadence === 'daily');
  const week = items.filter((i) => i.item.cadence !== 'daily');
  return [
    daily.length ? `${daily.filter(metAim).length} of ${daily.length} today` : null,
    week.length ? `${week.filter(metAim).length} of ${week.length} this week` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A short id for a new item. */
export function newItemId(): string {
  return Math.random().toString(36).slice(2, 10);
}
