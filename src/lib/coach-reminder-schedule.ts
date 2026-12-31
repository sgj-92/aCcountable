/**
 * Phone side of coach check-in reminders: replaces this phone's scheduled check-in notifications
 * with the given ones. The web app has none (see coach-reminder-schedule.web.ts).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { triggersFor, type CoachReminder } from './coach-reminder-logic';

const KEY = 'coach-reminder-ids';

export async function scheduleCoachReminders(reminders: (CoachReminder & { name: string })[], ask: boolean): Promise<boolean> {
  let { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask && reminders.length && canAskAgain) ({ status } = await Notifications.requestPermissionsAsync());
  const old: string[] = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
  await Promise.all(old.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
  await AsyncStorage.removeItem(KEY);
  if (status !== 'granted') return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Reminders',
      description: 'Nudges to finish your day, and to check in with the people you coach',
      importance: AndroidImportance.DEFAULT,
    });
  }
  const ids: string[] = [];
  for (const r of reminders) {
    for (const t of triggersFor(r)) {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: `Check in with ${r.name}`,
          body: 'See how their day went, and leave a comment or a verdict.',
          data: { type: 'coach-checkin', other: r.ownerId, name: r.name },
        },
        trigger:
          t.weekday == null
            ? { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: t.hour, minute: t.minute, channelId: 'reminders' }
            : { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: t.weekday, hour: t.hour, minute: t.minute, channelId: 'reminders' },
      });
      ids.push(id);
    }
  }
  await AsyncStorage.setItem(KEY, JSON.stringify(ids));
  return true;
}
