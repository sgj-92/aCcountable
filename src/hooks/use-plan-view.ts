import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

export type PlanView = 'training' | 'food';
const KEY = 'plan-tab-view';

/** Which half of the Plan tab is showing: Training or Food. Remembered on this device. */
export function usePlanView(): [PlanView, (v: PlanView) => void] {
  const [view, setView] = useState<PlanView>('training');
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (v === 'training' || v === 'food') setView(v);
      })
      .catch(() => {});
  }, []);
  const set = useCallback((v: PlanView) => {
    setView(v);
    AsyncStorage.setItem(KEY, v).catch(() => {});
  }, []);
  return [view, set];
}
