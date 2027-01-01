/**
 * Getting started: the welcome pop-up (shown once per account on each phone) and the setup
 * checklist, each step worked out from what's already set up, or ticked off by hand.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { getProfile, isProfileComplete } from './api';
import { checklistsFor, getAccess } from './coach';
import { listCoachReminders } from './coach-reminders';
import { getDayReminderTime } from './day-reminder';
import { supabase } from './supabase';

const seenKey = (me: string) => `welcome-seen:${me}`;
const marksKey = (me: string) => `setup-marks:${me}`;

/** Whether this account has seen the welcome pop-up on this phone. */
export const welcomeSeen = async (me: string) => (await AsyncStorage.getItem(seenKey(me)).catch(() => '1')) === '1';
export const setWelcomeSeen = (me: string) => AsyncStorage.setItem(seenKey(me), '1').catch(() => {});

/** Steps ticked off by hand (or by doing them from the checklist). */
export async function setupMarks(me: string): Promise<Set<string>> {
  const v = await AsyncStorage.getItem(marksKey(me)).catch(() => null);
  try {
    return new Set(v ? (JSON.parse(v) as string[]) : []);
  } catch {
    return new Set();
  }
}

export async function markSetup(me: string, key: string, done = true): Promise<void> {
  if (!me) return;
  const marks = await setupMarks(me);
  if (done) marks.add(key);
  else marks.delete(key);
  await AsyncStorage.setItem(marksKey(me), JSON.stringify([...marks])).catch(() => {});
}

export interface SetupStep {
  key: string;
  title: string;
  body: string;
  /** Worked out from what's set up (else only ticked by hand). */
  done: boolean;
  /** What the step's button opens. */
  action?: { label: string; href: string; params?: Record<string, string> };
  /** For coaches (shown under "For your clients"). */
  coach?: boolean;
}

/** Where everything stands: the steps for you, then for the people you coach (if any). */
export async function loadSetup(me: string): Promise<{ steps: SetupStep[]; simple: boolean }> {
  const native = Platform.OS !== 'web';
  const [profile, access, lists, rated, reminder, coachReminders, expectations, marks] = await Promise.all([
    getProfile().catch(() => null),
    getAccess().catch(() => null),
    checklistsFor(me).catch(() => []),
    supabase
      .from('day_checkins')
      .select('date')
      .eq('user_id', me)
      .or('eating.not.is.null,effort.not.is.null')
      .limit(1)
      .then((r) => (r.data ?? []).length > 0, () => false),
    getDayReminderTime(),
    native ? listCoachReminders().catch(() => []) : Promise.resolve([]),
    supabase
      .from('coach_checklists')
      .select('owner_id')
      .eq('coach_id', me)
      .neq('owner_id', me)
      .eq('added_by', 'coach')
      .limit(1)
      .then((r) => (r.data ?? []).length > 0, () => false),
    setupMarks(me),
  ]);
  const clients = access?.clients ?? [];
  const people = (access?.coaches.length ?? 0) + clients.length;
  const m = (k: string) => marks.has(k);
  const first = clients[0];
  const firstName = first ? first.name || first.email || 'your client' : '';

  const steps: SetupStep[] = [
    {
      key: 'about',
      title: 'Your details and targets',
      body: 'Age, height, weight and goal, so your calories and macros are worked out for you.',
      done: isProfileComplete(profile) || m('about'),
      action: { label: 'Open Profile', href: '/profile' },
    },
    {
      key: 'mode',
      title: 'Simple or full app',
      body: 'Simple: a quick daily check-in (how eating and training went) without counting anything. Full: log food and training against your targets. Switch any time in Profile.',
      done: m('mode') || !!profile?.simple_mode,
    },
    ...(native
      ? [
          {
            key: 'reminder',
            title: 'Your check-in reminder',
            body: reminder.time
              ? `A nudge to check in and close the day, now ${reminder.time}. Choose a morning or evening time, or turn it off.`
              : 'Off. Turn it on for a nudge to check in and close the day.',
            done: reminder.chosen || m('reminder'),
            action: { label: 'Choose a time', href: '/my-reminder' },
          },
        ]
      : []),
    {
      key: 'people',
      title: 'Connect with your coach',
      body: 'Invite your coach, a friend or your support group to see your diary and message you, or enter the code they sent you.',
      done: people > 0 || m('people'),
      action: { label: 'Invite someone', href: '/invite' },
    },
    {
      key: 'checklist',
      title: 'Checklists',
      body: 'Your coach’s expectations and daily or weekly tasks show on Today to tick off. Add tasks a coach gave you in person too.',
      done: lists.length > 0 || m('checklist'),
      action: { label: 'Add tasks', href: '/my-checklist' },
    },
    {
      key: 'journey',
      title: 'Journey and rating your days',
      body: 'Rate how eating and effort went each day. The Journey shows your road so far: days, weigh-ins, training and your coach’s comments.',
      done: rated || m('journey'),
      action: { label: 'Open Journey', href: '/journey' },
    },
    ...(native
      ? [
          {
            key: 'widgets',
            title: 'Home-screen widgets',
            body: `Macros, Today and Checklist. Long-press the home screen, ${Platform.OS === 'ios' ? 'Edit, Add Widget' : 'Widgets'}, aCcountable. Tick it off here once added.`,
            done: m('widgets'),
          },
        ]
      : []),
    ...(clients.length
      ? [
          {
            key: 'coach-reminders',
            title: 'Check-in reminders for your clients',
            body: 'A reminder on your phone to check in with each client, at a time and on days you choose.',
            done: coachReminders.length > 0 || m('coach-reminders'),
            action: { label: clients.length > 1 ? `Start with ${firstName}` : 'Set a reminder', href: '/checkin-reminder', params: { id: first.id, name: firstName } },
            coach: true,
          },
          {
            key: 'coach-expectations',
            title: 'Expectations and checklists for your clients',
            body: 'What you expect of each client, with daily or weekly tasks they tick off. Mark whether each day met them from their Journey.',
            done: expectations || m('coach-expectations'),
            action: { label: clients.length > 1 ? `Start with ${firstName}` : 'Set expectations', href: '/client-checklist', params: { id: first.id, name: firstName } },
            coach: true,
          },
        ]
      : []),
  ];
  return { steps, simple: !!profile?.simple_mode };
}
