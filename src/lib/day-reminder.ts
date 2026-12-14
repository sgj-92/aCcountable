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
const HOUR = 9;
const MINUTE = 30;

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
    if (status !== 'granted') return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('reminders', {
        name: 'Reminders',
        description: 'A nudge when yesterday’s diary is still open',
        importance: AndroidImportance.DEFAULT,
      });
    }
    const about = todayDone ? addDays(today, 1) : today;
    const at = parseISODate(addDays(about, 1));
    at.setHours(HOUR, MINUTE, 0, 0);
    if (at.getTime() <= Date.now()) return;
    const id = await Notifications.scheduleNotificationAsync({
      content: {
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
