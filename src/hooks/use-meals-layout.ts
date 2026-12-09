import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export type MealsLayout = 'timeline' | 'cards';
const KEY = 'today-meals-layout';

/** How Today shows meals: a timeline (default) or one card per meal. Remembered on this device. */
export function useMealsLayout(): [MealsLayout, (l: MealsLayout) => void] {
  const [layout, setLayout] = useState<MealsLayout>('timeline');
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (v === 'timeline' || v === 'cards') setLayout(v);
      })
      .catch(() => {});
  }, []);
  const set = (l: MealsLayout) => {
    setLayout(l);
    AsyncStorage.setItem(KEY, l).catch(() => {});
  };
  return [layout, set];
}

const COLLAPSED_KEY = 'today-meals-collapsed';

/** Today's meals collapsed to one line each (the day at a glance). Remembered on this device. */
export function useMealsCollapsed(): [boolean, (on: boolean) => void] {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(COLLAPSED_KEY)
      .then((v) => {
        if (v === '1') setCollapsed(true);
      })
      .catch(() => {});
  }, []);
  const set = (on: boolean) => {
    setCollapsed(on);
    AsyncStorage.setItem(COLLAPSED_KEY, on ? '1' : '0').catch(() => {});
  };
  return [collapsed, set];
}
