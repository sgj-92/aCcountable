/**
 * Phone notifications for messages from your people. Registers this phone's Expo push token
 * against your account (the `coach` edge function sends to it when someone messages you) and
 * opens the conversation when a notification is tapped. The web app has none (see push.web.ts).
 */
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { forgetAccount } from './accounts';
import { supabase } from './supabase';

/** The conversation on screen, so a message in it doesn't also pop up a banner. */
let openConversation: string | null = null;
export const setOpenConversation = (other: string | null) => {
  openConversation = other;
};

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // The rest timer is on screen while the app is open; its notification is for when it isn't.
    const showing = n.request.content.data?.type === 'rest' || (n.request.content.data?.other === openConversation && openConversation != null);
    return { shouldPlaySound: !showing, shouldSetBadge: false, shouldShowBanner: !showing, shouldShowList: !showing };
  },
});

let token: string | null = null;

/**
 * Turns notifications on for this phone. `ask`: show the permission prompt if they haven't
 * answered yet; otherwise only register if they already said yes. Never throws.
 */
export async function registerForPush(ask: boolean): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('messages', {
        name: 'Messages',
        description: 'Messages from your coach and the people you’re connected with',
        importance: AndroidImportance.HIGH,
      });
    }
    let { status, canAskAgain } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && ask && canAskAgain) ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return false;
    const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    const t = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const { error } = await supabase.rpc('claim_push_token', { p_token: t, p_platform: Platform.OS });
    if (error) throw new Error(error.message);
    token = t;
    return true;
  } catch (e) {
    // No Firebase config in this build, a simulator, offline… messages still arrive in the app.
    console.warn('Notifications unavailable:', e instanceof Error ? e.message : e);
    return false;
  }
}

/** Signs out, first stopping notifications to this phone for the account. */
export async function signOut() {
  const { data } = await supabase.auth.getSession();
  if (data.session) await forgetAccount(data.session.user.id);
  if (token) await supabase.from('push_tokens').delete().eq('token', token).then(() => {}, () => {});
  token = null;
  await supabase.auth.signOut();
}

/** Tapping a notification opens what it's about (also when it launched the app). */
export function useNotificationTaps(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const open = (n: Notifications.Notification) => {
      const d = n.request.content.data as
        | { type?: string; other?: unknown; name?: unknown; date?: unknown; groupId?: unknown }
        | undefined;
      // Someone high-fived your day: open the group on that day.
      if (d?.type === 'cheer') {
        router.navigate({
          pathname: '/community',
          params: { ...(typeof d.date === 'string' ? { date: d.date } : {}), ...(typeof d.groupId === 'string' ? { group: d.groupId } : {}) },
        });
        Notifications.clearLastNotificationResponse();
        return;
      }
      // The morning reminder about an open day, the evening training check-in, or your coach's
      // review of a day: open that day on Today.
      if ((d?.type === 'close-day' || d?.type === 'plan-check' || d?.type === 'review') && typeof d.date === 'string') {
        router.navigate({ pathname: '/', params: { date: d.date } });
        Notifications.clearLastNotificationResponse();
        return;
      }
      // Your reminder to check in with someone you coach: open their Journey.
      if (d?.type === 'coach-checkin' && typeof d.other === 'string') {
        router.push({ pathname: '/client-journey', params: { id: d.other, name: typeof d.name === 'string' ? d.name : '' } });
        Notifications.clearLastNotificationResponse();
        return;
      }
      // Someone you see checked in for the day (simple version): open their day.
      if (d?.type === 'checkin' && typeof d.other === 'string' && typeof d.date === 'string') {
        router.push({ pathname: '/client', params: { id: d.other, name: typeof d.name === 'string' ? d.name : '', date: d.date } });
        Notifications.clearLastNotificationResponse();
        return;
      }
      // Someone accepted your invite: they're in Your people.
      if (d?.type === 'joined') {
        router.navigate('/community');
        Notifications.clearLastNotificationResponse();
        return;
      }
      // Your coach changed your expectations or checklist: it's on Today.
      if (d?.type === 'checklist') {
        router.navigate('/');
        Notifications.clearLastNotificationResponse();
        return;
      }
      if (d?.type !== 'message' || typeof d.other !== 'string') return;
      router.push({ pathname: '/messages', params: { other: d.other, name: typeof d.name === 'string' ? d.name : '' } });
      Notifications.clearLastNotificationResponse();
    };
    const last = Notifications.getLastNotificationResponse();
    if (last?.notification) open(last.notification);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification));
    return () => sub.remove();
  }, [enabled]);
}
