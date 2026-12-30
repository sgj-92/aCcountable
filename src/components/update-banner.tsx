import * as Updates from 'expo-updates';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { shouldCheck, shouldRestartOnReturn } from '@/lib/update-policy';

/** Updates only exist in store and TestFlight builds (not Expo Go, development or the website). */
const ACTIVE = Updates.isEnabled && !__DEV__ && Platform.OS !== 'web';

export function UpdateBanner() {
  return ACTIVE ? <UpdateWatcher /> : null;
}

/**
 * Keeps the app on the latest version. Looks for an update on opening and on coming back to the
 * app (at most every 15 minutes) and downloads it. Back after a couple of minutes away, it
 * restarts straight into it; while you're using the app, a banner offers Restart instead.
 */
function UpdateWatcher() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { isUpdatePending } = Updates.useUpdates();
  const [dismissed, setDismissed] = useState(false);
  const pending = useRef(false);
  const lastCheck = useRef<number | null>(null);
  const leftAt = useRef<number | null>(null);

  const restart = () =>
    Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: c.bg, spinner: { color: c.accent }, fade: true } }).catch(() => {});

  useEffect(() => {
    pending.current = isUpdatePending;
  }, [isUpdatePending]);

  useEffect(() => {
    async function check() {
      if (!shouldCheck(lastCheck.current, Date.now())) return;
      lastCheck.current = Date.now();
      try {
        const r = await Updates.checkForUpdateAsync();
        if (r.isAvailable) await Updates.fetchUpdateAsync();
      } catch {
        // Offline or the update server is busy: try again next time.
      }
    }
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt.current = Date.now();
      if (state !== 'active') return;
      const away = leftAt.current == null ? null : Date.now() - leftAt.current;
      leftAt.current = null;
      if (shouldRestartOnReturn(pending.current, away)) restart();
      else check();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!isUpdatePending || dismissed) return null;
  return (
    <Animated.View
      entering={FadeInUp}
      exiting={FadeOutUp}
      pointerEvents="box-none"
      style={{ position: 'absolute', top: insets.top + 6, left: Spacing.md, right: Spacing.md, zIndex: 1000 }}>
      <View
        accessibilityRole="alert"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.sm,
          paddingVertical: 10,
          paddingLeft: Spacing.md,
          paddingRight: 8,
          borderRadius: Radius.lg,
          backgroundColor: c.text,
          shadowColor: '#000',
          shadowOpacity: 0.18,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 6 },
          elevation: 8,
        }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.bg, fontSize: 15, fontWeight: '700' }}>Update ready</Text>
          <Text style={{ color: c.bg, opacity: 0.75, fontSize: 13 }}>Restart to get the latest aCcountable.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Restart now to update"
          onPress={restart}
          style={({ pressed }) => ({
            height: 34,
            paddingHorizontal: 14,
            borderRadius: Radius.pill,
            backgroundColor: pressed ? c.accentPressed : c.accent,
            alignItems: 'center',
            justifyContent: 'center',
          })}>
          <Text style={{ color: c.onAccent, fontSize: 14, fontWeight: '700' }}>Restart</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Later" hitSlop={10} onPress={() => setDismissed(true)} style={{ padding: 4 }}>
          <Icon name="close" size={16} color={c.bg} strokeWidth={2.4} />
        </Pressable>
      </View>
    </Animated.View>
  );
}
