/**
 * Whether this account uses the simple version (a daily check-in instead of the full diary).
 * It lives on the profile; a copy per account on the phone lets the tab bar know at once,
 * before anything loads.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

import { useAuth } from '@/hooks/use-auth';
import { updateProfile } from './api';

const key = (userId: string) => `simple-mode:${userId}`;
const known = new Map<string, boolean>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** Notes what the profile says (Today calls this whenever the profile loads). */
export function noteSimpleMode(userId: string, on: boolean) {
  if (known.get(userId) === on) return;
  known.set(userId, on);
  AsyncStorage.setItem(key(userId), on ? '1' : '0').catch(() => {});
  changed();
}

/** Turns the simple version on or off for this account. */
export async function setSimpleMode(userId: string, on: boolean) {
  await updateProfile(userId, { simple_mode: on });
  noteSimpleMode(userId, on);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useSimpleMode(): boolean {
  const userId = useAuth().session?.user.id ?? '';
  // First use on this launch: read the phone's copy.
  useEffect(() => {
    if (!userId || known.has(userId)) return;
    AsyncStorage.getItem(key(userId))
      .then((v) => {
        if (!known.has(userId)) {
          known.set(userId, v === '1');
          changed();
        }
      })
      .catch(() => {});
  }, [userId]);
  return useSyncExternalStore(
    subscribe,
    () => known.get(userId) === true,
    () => false,
  );
}
