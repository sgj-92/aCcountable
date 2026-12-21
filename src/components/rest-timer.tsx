import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Num, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { clock } from '@/lib/workout-logic';

/** Rest between sets: counts down, with −15 s / +15 s and Skip. Calls onDone at zero. */
export function RestTimer({
  endsAt,
  total,
  next,
  onAdjust,
  onSkip,
  onDone,
}: {
  endsAt: number;
  total: number;
  next: string | null;
  onAdjust: (deltaSec: number) => void;
  onSkip: () => void;
  onDone: () => void;
}) {
  const c = useTheme();
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left > 0) return;
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onDone();
  }, [left, onDone]);

  const share = total > 0 ? Math.min(1, left / total) : 0;
  const small = (label: string, onPress: () => void, a11y: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({ height: 36, minWidth: 52, paddingHorizontal: 10, borderRadius: 18, backgroundColor: pressed ? c.pressed : c.raised, alignItems: 'center', justifyContent: 'center' })}>
      <T style={{ fontWeight: '600' }}>{label}</T>
    </Pressable>
  );

  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.line, padding: Spacing.md, gap: Spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="caption" color={c.text2}>
            REST
          </T>
          <Num size="m">
            {clock(left)}
          </Num>
        </View>
        {small('−15', () => onAdjust(-15), 'Fifteen seconds less')}
        {small('+15', () => onAdjust(15), 'Fifteen seconds more')}
        {small('Skip', onSkip, 'Skip rest')}
      </View>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: c.raised, overflow: 'hidden' }}>
        <View style={{ width: `${share * 100}%`, height: 4, backgroundColor: c.accentLine }} />
      </View>
      {next ? (
        <T variant="footnote" numberOfLines={1}>
          Next: {next}
        </T>
      ) : null}
    </View>
  );
}
