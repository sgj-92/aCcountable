/** The web app has no phone notifications; same API as coach-reminder-schedule.ts. */
import type { CoachReminder } from './coach-reminder-logic';

export async function scheduleCoachReminders(_reminders: (CoachReminder & { name: string })[], _ask: boolean): Promise<boolean> {
  return false;
}
