/**
 * An evening check-in when today's planned training isn't ticked off yet: "Did you get to …?"
 * Rescheduled whenever Today loads, so it's cancelled once the session is done (or logged from
 * Health / WHOOP). Only if notifications are already allowed; it never asks. The web app has none
 * (see plan-reminder.web.ts).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { parseISODate } from './dates';

const KEY = 'plan-reminder-id';
const HOUR = 19;
const MINUTE = 30;

/** `open`: titles of today's sessions still to do (empty cancels the check-in). Never throws. */
export async function schedulePlanCheckIn(today: string, open: string[]): Promise<void> {
  try {
    const old = await AsyncStorage.getItem(KEY);
    if (old) {
      await Notifications.cancelScheduledNotificationAsync(old).catch(() => {});
      await AsyncStorage.removeItem(KEY);
    }
    if (!open.length) return;
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return;
    const at = parseISODate(today);
    at.setHours(HOUR, MINUTE, 0, 0);
    if (at.getTime() <= Date.now()) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('reminders', {
        name: 'Reminders',
        description: 'Nudges about your diary and training plan',
        importance: AndroidImportance.DEFAULT,
      });
    }
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Did you get to ${open.join(' and ')}?`,
        body: 'Tick it off, or ask your coach to rework your day.',
        data: { type: 'plan-check', date: today },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'reminders' },
    });
    await AsyncStorage.setItem(KEY, id);
  } catch (e) {
    console.warn('Plan check-in unavailable:', e instanceof Error ? e.message : e);
  }
}
