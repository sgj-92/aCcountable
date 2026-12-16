import { router } from 'expo-router';
import { View } from 'react-native';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { PressableScale } from '@/components/pressable-scale';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Today's logging buttons, beside the Meals heading: round icon buttons for Scan meal, Add food,
 * and + for building a meal, writing out the day, a session or a weigh-in.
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
  const round = { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' } as const;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Log" style={{ flexDirection: 'row', gap: Spacing.sm }}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="Scan meal"
        onPress={onScan}
        hitSlop={4}
        style={({ pressed }) => ({ ...round, backgroundColor: pressed ? c.accentPressed : c.accent })}>
        <Icon name="camera" size={19} color={c.onAccent} strokeWidth={2.1} />
      </PressableScale>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="Add food"
        onPress={onAddFood}
        hitSlop={4}
        style={({ pressed }) => ({ ...round, backgroundColor: pressed ? c.pressed : c.surface })}>
        <Icon name="search" size={18} color={c.text} strokeWidth={2.1} />
      </PressableScale>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="More: build a meal, log your day, a session or weight"
        hitSlop={4}
        onPress={() =>
          showMenu([
            ...(onBuildMeal ? [{ label: 'Build a meal (scan each food)', onPress: onBuildMeal }] : []),
            ...(onLogDay ? [{ label: 'Write out your day', onPress: onLogDay }] : []),
            { label: 'Log session', onPress: onLogSession },
            { label: 'Training plan & coach', onPress: () => router.navigate({ pathname: '/plan', params: { view: 'training', at: String(Date.now()) } }) },
            { label: 'Weigh in', onPress: onWeighIn },
          ])
        }
        style={({ pressed }) => ({ ...round, backgroundColor: pressed ? c.pressed : c.surface })}>
        <Icon name="plus" size={20} color={c.text} strokeWidth={2.3} />
      </PressableScale>
    </View>
  );
}
