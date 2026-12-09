/**
 * Whether WHOOP shows in the app. Off: no WHOOP import, and wording says "your workout history"
 * (Apple Health / Health Connect workouts fill the same history). Remembered on this device; until
 * it's set, it's off when Health is linked and on otherwise.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

import { healthEnabled, healthName } from './health-sync';

const KEY = 'whoop-enabled';
let value: boolean | null = null;
const listeners = new Set<() => void>();
let loading: Promise<void> | null = null;

function load() {
  loading ??= AsyncStorage.getItem(KEY)
    .catch(() => null)
    .then(async (v) => {
      const next = v === '1' ? true : v === '0' ? false : !(await healthEnabled().catch(() => false));
      if (value == null) {
        value = next;
        listeners.forEach((l) => l());
      }
    });
  return loading;
}

export function setWhoopEnabled(on: boolean) {
  value = on;
  AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});
  listeners.forEach((l) => l());
}

/** True while it's still loading, so nothing flashes away on first paint for WHOOP users. */
export function useWhoopEnabled(): boolean {
  useEffect(() => {
    load();
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => value ?? true,
    () => true,
  );
}

/** Where burns come from, for wording: "WHOOP", or "Apple Health" / "Health Connect", or "your tracker". */
export function burnSourceName(whoop: boolean): string {
  return whoop ? 'WHOOP' : (healthName ?? 'your tracker');
}
