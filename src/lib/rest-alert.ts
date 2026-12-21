/**
 * A heads-up when rest is over, for when the phone is locked or you've switched app. Only if
 * notifications are already allowed; it never asks. The web app has none (see rest-alert.web.ts).
 */
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

let scheduled: string | null = null;

export async function cancelRestAlert(): Promise<void> {
  const id = scheduled;
  scheduled = null;
  if (id) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}

/** Never throws. */
export async function scheduleRestAlert(seconds: number, next: string | null): Promise<void> {
  try {
    await cancelRestAlert();
    if (seconds < 5) return;
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('rest', {
        name: 'Rest timer',
        description: 'When rest between sets is over',
        importance: AndroidImportance.HIGH,
      });
    }
    scheduled = await Notifications.scheduleNotificationAsync({
      content: { title: 'Rest’s over', body: next ? `Next: ${next}` : 'On to the next set.', data: { type: 'rest' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.round(seconds), channelId: 'rest' },
    });
  } catch (e) {
    console.warn('Rest alert unavailable:', e instanceof Error ? e.message : e);
  }
}
