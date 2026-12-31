/**
 * What the home-screen widget shows on this phone: "macros" (calories, protein, fat and carbs
 * against the targets) or "today" (calories left, the day's training, water and the plan day).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export type WidgetMode = 'macros' | 'today' | 'checklist';
const KEY = 'widget-mode';

let current: WidgetMode = 'macros';
let loaded: Promise<WidgetMode> | null = null;
const listeners = new Set<(m: WidgetMode) => void>();

function load() {
  loaded ??= AsyncStorage.getItem(KEY)
    .then((v) => (current = v === 'today' || v === 'checklist' ? v : 'macros'))
    .catch(() => current);
  return loaded;
}

export function setWidgetMode(mode: WidgetMode) {
  current = mode;
  loaded = Promise.resolve(mode);
  AsyncStorage.setItem(KEY, mode).catch(() => {});
  listeners.forEach((l) => l(mode));
}

export function useWidgetMode(): WidgetMode {
  const [mode, setMode] = useState(current);
  useEffect(() => {
    let live = true;
    load().then((m) => live && setMode(m));
    listeners.add(setMode);
    return () => {
      live = false;
      listeners.delete(setMode);
    };
  }, []);
  return mode;
}
