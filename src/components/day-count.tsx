import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { fmt } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';

interface Count {
  value: number;
  target: number;
}

/**
 * The day's count in one quiet line: kcal, protein, fat and carbs eaten against their targets,
 * each over a hairline bar. Tapping it shows (or hides) the full breakdown.
 */
export function DayCount({
  kcal,
  protein,
  fat,
  carbs,
  expanded,
  onPress,
}: {
  kcal: Count;
  protein: Count;
  fat: Count;
  carbs: Count;
  expanded: boolean;
  onPress: () => void;
}) {
  const c = useTheme();
  const cols: { key: string; letter?: string; count: Count; color: string; label: string }[] = [
    { key: 'kcal', count: kcal, color: c.accent, label: 'calories' },
    { key: 'p', letter: 'P', count: protein, color: c.protein, label: 'grams protein' },
    { key: 'f', letter: 'F', count: fat, color: c.fat, label: 'grams fat' },
    { key: 'c', letter: 'C', count: carbs, color: c.carbs, label: 'grams carbs' },
  ];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={cols.map((x) => `${fmt(x.count.value)} of ${fmt(x.count.target)} ${x.label}`).join(', ')}
      accessibilityHint={expanded ? 'Hides the breakdown' : 'Shows how the target is made up'}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', gap: 10, paddingHorizontal: 4, paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}>
      {cols.map((x) => {
        const over = x.count.target > 0 && x.count.value > x.count.target * 1.05;
        const frac = x.count.target > 0 ? Math.min(1, x.count.value / x.count.target) : 0;
        return (
          <View key={x.key} style={{ flex: x.key === 'kcal' ? 1.3 : 1, gap: 6, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {x.letter ? (
                <Text style={{ color: c.text, fontSize: 14, fontWeight: '800' }}>{x.letter}</Text>
              ) : (
                <Icon name="flame" size={15} color={c.text} strokeWidth={2.2} />
              )}
              {/* Plain numbers and thin spaces, so four fit across a phone. */}
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{ flexShrink: 1, color: over ? c.alert : c.text, fontSize: 14, fontVariant: ['tabular-nums'] }}>
                {Math.round(x.count.value)}
                <Text style={{ color: c.text2 }}>
                  {'\u2009/\u2009'}
                  {Math.round(x.count.target)}
                </Text>
              </Text>
            </View>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: c.track, overflow: 'hidden' }}>
              <View style={{ width: `${frac * 100}%`, height: 4, borderRadius: 2, backgroundColor: over ? c.alert : x.color }} />
            </View>
          </View>
        );
      })}
    </Pressable>
  );
}
