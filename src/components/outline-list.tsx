import { router } from 'expo-router';
import { Alert, Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { fmt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { FoodEntry } from '@/lib/api';
import { formatClock } from '@/lib/fasting';
import { foodsLeft } from '@/lib/outline-logic';
import { deleteOutline, type MealOutline } from '@/lib/outlines';

/**
 * The day's meals listed on the Plan tab (no amounts). Tapping one fills it in: scan or search
 * each food as it's eaten, and they're logged together as that meal.
 *
 * `pendingOnly` (Today): just the ones with nothing logged yet; the rest are on the timeline.
 */
export function OutlineList({
  outlines,
  food,
  date,
  title,
  pendingOnly,
  onChanged,
}: {
  outlines: MealOutline[];
  /** The day's food entries. */
  food: FoodEntry[];
  date: string;
  title?: string;
  pendingOnly?: boolean;
  onChanged: () => void;
}) {
  const c = useTheme();
  const rows = outlines
    .map((o) => {
      const logged = food.filter((f) => f.group_id === o.group_id);
      return { o, logged, left: foodsLeft(o.foods, logged), kcal: logged.reduce((t, f) => t + f.kcal, 0) };
    })
    .filter((r) => !pendingOnly || r.logged.length === 0);
  if (!rows.length) return null;

  const remove = (o: MealOutline, logged: number) =>
    Alert.alert(
      `Take ${o.name} off the day?`,
      logged ? 'The foods already logged in it stay in your diary.' : undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => deleteOutline(o.id).then(onChanged, () => {}) },
      ],
    );

  return (
    <View style={{ gap: Spacing.sm }}>
      {title ? <Overline>{title}</Overline> : null}
      {rows.map(({ o, logged, left, kcal }) => {
        const sub = logged.length
          ? `${logged.length} logged · ${fmt(kcal)} kcal${left.length ? ` · still ${left.join(', ')}` : ''}`
          : o.foods.length
            ? o.foods.join(' · ')
            : 'Tap to add its foods';
        return (
          <Pressable
            key={o.id}
            accessibilityRole="button"
            accessibilityLabel={`${o.name}${o.eaten_at != null ? ` at ${formatClock(o.eaten_at)}` : ''}. ${sub}`}
            accessibilityHint="Add its foods as you eat them"
            onPress={() =>
              router.push({
                pathname: '/build-meal',
                params: { date, group: o.group_id, name: o.name, ...(o.eaten_at != null ? { time: String(o.eaten_at) } : {}) },
              })
            }
            onLongPress={() => remove(o, logged.length)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: Spacing.md,
              minHeight: 60,
              paddingLeft: Spacing.lg,
              paddingRight: 6,
              paddingVertical: 10,
              borderRadius: 16,
              backgroundColor: logged.length ? c.surface : 'transparent',
              borderWidth: logged.length ? 0 : 1.5,
              borderStyle: 'dashed',
              borderColor: c.text3,
              opacity: pressed ? 0.7 : 1,
            })}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={2} style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>
                {o.eaten_at != null ? (
                  <Text style={{ color: c.text2, fontVariant: ['tabular-nums'] }}>{formatClock(o.eaten_at)} · </Text>
                ) : null}
                {o.name}
              </Text>
              <Text numberOfLines={2} style={{ color: c.text2, fontSize: 13, lineHeight: 18 }}>
                {sub}
              </Text>
            </View>
            <View
              style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="plus" size={18} color={c.accentText} strokeWidth={2.4} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${o.name}`}
              hitSlop={6}
              onPress={() => remove(o, logged.length)}
              style={{ width: 32, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="close" size={15} color={c.text3} strokeWidth={2.4} />
            </Pressable>
          </Pressable>
        );
      })}
    </View>
  );
}
