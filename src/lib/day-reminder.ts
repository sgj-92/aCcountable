/**
 * A morning reminder when the day before is still open: "fill it in, close it, or mark it
 * Diary only". Rescheduled whenever Today opens or a day is closed, so it only fires if you
 * haven't finished the day by the next morning. The web app has none (see day-reminder.web.ts).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { addDays, parseISODate } from './dates';

const KEY = 'day-reminder-id';
const TIME_KEY = 'day-reminder-time';
/** The check-in reminder's time until you choose one. */
export const DEFAULT_REMINDER_TIME = '09:30';

/**
 * Your check-in reminder's time ('HH:MM'), null when you've turned it off; `chosen`: whether
 * you've picked it (or left it at 9:30 without looking).
 */
export async function getDayReminderTime(): Promise<{ time: string | null; chosen: boolean }> {
  const v = await AsyncStorage.getItem(TIME_KEY).catch(() => null);
  if (v === 'off') return { time: null, chosen: true };
  return v && /^\d{2}:\d{2}$/.test(v) ? { time: v, chosen: true } : { time: DEFAULT_REMINDER_TIME, chosen: false };
}

/** Sets the reminder's time (null: off). Today reschedules it when it next opens. */
export async function setDayReminderTime(time: string | null): Promise<void> {
  await AsyncStorage.setItem(TIME_KEY, time ?? 'off');
}

/**
 * When the reminder about `about` goes off: a morning time is the next morning (the day's
 * still open); an afternoon or evening time is that evening (time to check in).
 */
export function reminderAt(about: string, time: string): Date {
  const [h, m] = time.split(':').map(Number);
  const at = parseISODate(h < 12 ? addDays(about, 1) : about);
  at.setHours(h, m, 0, 0);
  return at;
}

/**
 * Schedules the reminder about the day it should cover: `today`, or tomorrow when today is
 * already closed. `ask`: show the permission prompt if they haven't answered yet. Never throws.
 */
export async function scheduleDayReminder(today: string, todayDone: boolean, ask = false): Promise<void> {
  try {
    let { status, canAskAgain } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && ask && canAskAgain) ({ status } = await Notifications.requestPermissionsAsync());
    const old = await AsyncStorage.getItem(KEY);
    if (old) await Notifications.cancelScheduledNotificationAsync(old).catch(() => {});
    const { time } = await getDayReminderTime();
    if (status !== 'granted' || !time) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('reminders', {
        name: 'Reminders',
        description: 'A nudge when yesterday’s diary is still open',
        importance: AndroidImportance.DEFAULT,
      });
    }
    const about = todayDone ? addDays(today, 1) : today;
    const at = reminderAt(about, time);
    if (at.getTime() <= Date.now()) return;
    const evening = Number(time.slice(0, 2)) >= 12;
    const id = await Notifications.scheduleNotificationAsync({
      content: evening
        ? {
            title: 'Time to check in',
            body: 'How did today go? Add anything you missed, rate the day and close it.',
            data: { type: 'close-day', date: about },
          }
        : {
            title: 'Yesterday’s still open',
            body: 'Add anything you missed and close it, or mark it Diary only.',
            data: { type: 'close-day', date: about },
          },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'reminders' },
    });
    await AsyncStorage.setItem(KEY, id);
  } catch (e) {
    console.warn('Day reminder unavailable:', e instanceof Error ? e.message : e);
  }
}
