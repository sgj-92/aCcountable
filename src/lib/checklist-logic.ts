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
  /** 'client': the person added it themselves (tasks given in person). */
  added_by?: 'coach' | 'client';
}

/** One list per coach and who added it. */
export const listKey = (l: Pick<CoachChecklist, 'coach_id' | 'added_by'>) => `${l.coach_id}:${l.added_by ?? 'coach'}`;
export interface ChecklistTick {
  coach_id: string;
  item_id: string;
  period: string;
}
export interface DayItem {
  coachId: string;
  coachName: string;
  /** The list it's on (see listKey). */
  list: string;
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
          list: listKey(l),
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

/** How a day went on the coach's checklist: daily items ticked of all daily items, and other items ticked that day. */
export interface ChecklistDay {
  done: number;
  total: number;
  /** "Some days" items ticked on the day. */
  extra: number;
}

/**
 * Each day's checklist progress, from the first day anything was ticked (before that the
 * checklist probably didn't exist) up to and including `today`. Weekly items aren't counted.
 */
export function checklistByDay(lists: CoachChecklist[], ticks: ChecklistTick[], today: string): Record<string, ChecklistDay> {
  const items = lists.flatMap((l) => (l.items ?? []).map((item) => ({ coach: l.coach_id, item })));
  const daily = items.filter((i) => i.item.cadence === 'daily');
  const days = items.filter((i) => i.item.cadence === 'days');
  if (!daily.length && !days.length) return {};
  const ticked = new Set(ticks.map((t) => `${t.coach_id}|${t.item_id}|${t.period}`));
  const countable = new Set([...daily, ...days].map((i) => `${i.coach}|${i.item.id}`));
  const tickDates = ticks.filter((t) => countable.has(`${t.coach_id}|${t.item_id}`)).map((t) => t.period);
  const first = tickDates.length ? tickDates.reduce((a, b) => (a < b ? a : b)) : today;
  const out: Record<string, ChecklistDay> = {};
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const has = (i: { coach: string; item: ChecklistItem }) => ticked.has(`${i.coach}|${i.item.id}|${d}`);
    out[d] = { done: daily.filter(has).length, total: daily.length, extra: days.filter(has).length };
  }
  return out;
}

/** "2 of 3 done", "2 of 3 done + 1 more", "1 ticked". */
export function checklistDayText(c: ChecklistDay): string {
  if (!c.total) return `${c.extra} ticked`;
  return `${c.done} of ${c.total} done${c.extra ? ` + ${c.extra} more` : ''}`;
}
