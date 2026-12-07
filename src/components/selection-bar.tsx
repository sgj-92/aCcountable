import { Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const ABOVE_TAB_BAR = Platform.OS === 'web' ? 16 : 62 + 12;

/** Replaces the quick-log bar while foods are selected on Today: set their time / move them, or delete. */
export function SelectionBar({
  count,
  onCancel,
  onTime,
  onDelete,
}: {
  count: number;
  onCancel: () => void;
  onTime: () => void;
  onDelete: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const none = count === 0;
  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={`${count} selected`}
      style={{
        position: 'absolute',
        left: Spacing.lg,
        right: Spacing.lg,
        bottom: insets.bottom + ABOVE_TAB_BAR,
        ...(Platform.OS === 'web' ? { maxWidth: 688, marginHorizontal: 'auto' as const } : null),
        height: 66,
        borderRadius: 33,
        borderWidth: 1,
        borderColor: c.floatBorder,
        backgroundColor: c.surface,
        boxShadow: c.e1 === 'none' ? undefined : c.e1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        padding: 7,
      }}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="Cancel selecting"
        onPress={onCancel}
        style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="close" size={20} color={c.text} strokeWidth={2.4} />
      </PressableScale>
      <Text style={{ flex: 1, textAlign: 'center', color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
        {none ? 'Tap foods' : `${count} selected`}
      </Text>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`Delete ${count} selected`}
        onPress={onDelete}
        disabled={none}
        style={{ height: 52, paddingHorizontal: 16, borderRadius: 26, backgroundColor: c.raised, justifyContent: 'center', opacity: none ? 0.4 : 1 }}>
        <Text style={{ color: c.alert, fontSize: 15, fontWeight: '700' }}>Delete</Text>
      </PressableScale>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`Set the time or move ${count} selected`}
        onPress={onTime}
        disabled={none}
        style={({ pressed }) => ({
          height: 52,
          paddingHorizontal: 18,
          borderRadius: 26,
          backgroundColor: pressed ? c.accentPressed : c.accent,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          opacity: none ? 0.4 : 1,
        })}>
        <Icon name="clock" size={18} color={c.onAccent} strokeWidth={2.2} />
        <Text style={{ color: c.onAccent, fontSize: 15, fontWeight: '700' }}>Time</Text>
      </PressableScale>
    </View>
  );
}
