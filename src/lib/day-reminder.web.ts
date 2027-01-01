/** The web app has no phone notifications; same API as day-reminder.ts. */
export const DEFAULT_REMINDER_TIME = '09:30';
export async function scheduleDayReminder(_today: string, _todayDone: boolean, _ask = false): Promise<void> {}
export async function getDayReminderTime(): Promise<{ time: string | null; chosen: boolean }> {
  return { time: null, chosen: false };
}
export async function setDayReminderTime(_time: string | null): Promise<void> {}
