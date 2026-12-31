/**
 * A coach's reminder to check in with a client: a time of day and the weekdays it repeats on.
 * No database or notifications here, so it's tested alone (coach-reminders.ts does the rest).
 */

/** 1 = Monday … 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface CoachReminder {
  ownerId: string;
  /** "HH:MM", 24-hour, the coach's local time. */
  time: string;
  days: IsoWeekday[];
  enabled: boolean;
}

export const EVERY_DAY: IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];
export const WEEKDAYS: IsoWeekday[] = [1, 2, 3, 4, 5];
export const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Suggested times: after lunch, end of the working day, evening, before bed. */
export const TIME_PRESETS = ['13:00', '18:00', '20:30', '21:30'];
export const DEFAULT_TIME = '20:30';

export function validTime(t: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

/** Days in order, each once. */
export function normaliseDays(days: number[]): IsoWeekday[] {
  return [...new Set(days.filter((d): d is IsoWeekday => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b);
}

/** "Every day at 20:30", "Weekdays at 18:00", "Mon, Wed, Fri at 13:00". */
export function describeReminder(r: Pick<CoachReminder, 'time' | 'days'>): string {
  const days = normaliseDays(r.days);
  const when =
    days.length === 7
      ? 'Every day'
      : days.join() === WEEKDAYS.join()
        ? 'Weekdays'
        : days.join() === '6,7'
          ? 'Weekends'
          : days.map((d) => DAY_NAMES[d - 1]).join(', ');
  return `${when} at ${r.time}`;
}

/**
 * When to fire: one daily trigger for every day, otherwise one weekly trigger per day. Weekly
 * weekdays use the notification library's numbering (1 = Sunday … 7 = Saturday).
 */
export function triggersFor(r: Pick<CoachReminder, 'time' | 'days'>): { hour: number; minute: number; weekday?: number }[] {
  if (!validTime(r.time)) return [];
  const [hour, minute] = r.time.split(':').map(Number);
  const days = normaliseDays(r.days);
  if (!days.length) return [];
  if (days.length === 7) return [{ hour, minute }];
  return days.map((d) => ({ hour, minute, weekday: (d % 7) + 1 }));
}
