import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { PressableScale } from '@/components/pressable-scale';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Today's logging buttons, in place under Meals: Scan meal, Add food, and + for logging the day
 * with AI, a session or a weigh-in.
 */
export function QuickActions({
  onScan,
  onAddFood,
  onLogSession,
  onWeighIn,
  onLogDay,
  onBuildMeal,
}: {
  /** Name a meal, then scan or search each food in it. */
  onBuildMeal?: () => void;
  /** Describe the day so far and log it all at once with AI. */
  onLogDay?: () => void;
  onScan: () => void;
  onAddFood: () => void;
  onLogSession: () => void;
  onWeighIn: () => void;
}) {
  const c = useTheme();
  const round = { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' } as const;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Log" style={{ flexDirection: 'row', gap: Spacing.sm }}>
      <PressableScale
        accessibilityRole="button"
        onPress={onScan}
        style={({ pressed }) => ({
          ...round,
          flex: 1.3,
          flexDirection: 'row',
          gap: Spacing.sm,
          backgroundColor: pressed ? c.accentPressed : c.accent,
        })}>
        <Icon name="camera" size={19} color={c.onAccent} strokeWidth={2.1} />
        <Text maxFontSizeMultiplier={1.3} style={{ color: c.onAccent, fontSize: 15, fontWeight: '700' }}>
          Scan meal
        </Text>
      </PressableScale>
      <PressableScale
        accessibilityRole="button"
        onPress={onAddFood}
        style={({ pressed }) => ({
          ...round,
          flex: 1,
          flexDirection: 'row',
          gap: 6,
          backgroundColor: pressed ? c.pressed : c.surface,
        })}>
        <Icon name="search" size={17} color={c.text} strokeWidth={2.1} />
        <Text maxFontSizeMultiplier={1.3} style={{ color: c.text, fontSize: 15, fontWeight: '600' }}>
          Add food
        </Text>
      </PressableScale>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="More: build a meal, log your day, a session or weight"
        onPress={() =>
          showMenu([
            ...(onBuildMeal ? [{ label: 'Build a meal (scan each food)', onPress: onBuildMeal }] : []),
            ...(onLogDay ? [{ label: 'Write out your day', onPress: onLogDay }] : []),
            { label: 'Log session', onPress: onLogSession },
            { label: 'Training plan & coach', onPress: () => router.push('/training-plan') },
            { label: 'Weigh in', onPress: onWeighIn },
          ])
        }
        style={({ pressed }) => ({ ...round, width: 48, backgroundColor: pressed ? c.pressed : c.surface })}>
        <Icon name="plus" size={21} color={c.text} strokeWidth={2.3} />
      </PressableScale>
    </View>
  );
}
