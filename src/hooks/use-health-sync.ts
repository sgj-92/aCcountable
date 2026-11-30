import { useEffect } from 'react';
import { AppState } from 'react-native';

import type { Profile } from '@/lib/api';
import { syncHealth } from '@/lib/health-sync';

/**
 * Reads new workouts and weights from Apple Health / Health Connect when the screen opens and
 * whenever the app comes back to the front (at most every 10 minutes), and reloads if any arrived.
 */
export function useHealthSync(profile: Profile | undefined, onChanged: () => void) {
  const id = profile?.id;
  useEffect(() => {
    if (!profile) return;
    const go = () =>
      syncHealth(profile)
        .then((r) => {
          if (r && (r.workouts || r.confirmed || r.added || r.weighIns)) onChanged();
        })
        .catch(() => {});
    go();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') go();
    });
    return () => sub.remove();
    // Once per signed-in profile; the sync itself decides when to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}
