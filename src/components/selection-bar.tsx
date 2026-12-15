import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import type { FoodSelection } from '@/components/meal-card';
import { showMenu } from '@/components/menu';
import { PressableScale } from '@/components/pressable-scale';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addFood, copyEntries, deleteFood, ungroupFoods, updateFoods, type Meal } from '@/lib/api';
import { today } from '@/lib/dates';
import type { MealSlot } from '@/lib/meals';
import { deletePlanItems, logPlanItem, updatePlanItem } from '@/lib/plans';

const ABOVE_TAB_BAR = Platform.OS === 'web' ? 16 : 62 + 12;

/**
 * Replaces the quick-log bar while foods are selected on Today. The main button logs the
 * selected planned foods, or changes the day and time of the logged ones; ••• has the rest (move to a meal,
 * log again today, delete).
 */
export function SelectionBar({
  selection,
  date,
  slots,
  timeMode,
  onChanged,
}: {
  selection: FoodSelection;
  date: string;
  slots: MealSlot[];
  /** Meals by time only: no meals to move to. */
  timeMode: boolean;
  onChanged: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const all = [...selection.picked.values()];
  const foods = all.flatMap((p) => (p.kind === 'food' ? [p.entry] : []));
  const planned = all.flatMap((p) => (p.kind === 'plan' ? [p] : []));
  const none = all.length === 0;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  async function run(what: string, fn: () => Promise<unknown>) {
    setBusy(true);
    try {
      await fn();
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      Alert.alert(`Couldn’t ${what}`, e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    selection.stop();
    onChanged();
  }

  const logPlanned = () =>
    run('log them', async () => {
      for (const p of planned) await logPlanItem(p.item, p.grams);
    });
  // Review the amounts first.
  const toPantry = () => {
    router.push({ pathname: '/pantry-save', params: { ids: foods.map((f) => f.id).join(',') } });
    selection.stop();
  };
  const setTime = () => {
    router.push({ pathname: '/meal-time', params: { date, ids: foods.map((f) => f.id).join(',') } });
    selection.stop();
  };
  // Grouping: two or more foods become one named row; picked groups can be split up again.
  const groupIds = [...new Set(foods.map((f) => f.group_id).filter((g): g is string => !!g))];
  const groupThem = () => {
    router.push({ pathname: '/group-foods', params: { date, ids: foods.map((f) => f.id).join(',') } });
    selection.stop();
  };
  const renameGroup = () => {
    router.push({ pathname: '/group-foods', params: { date, group: groupIds[0] } });
    selection.stop();
  };
  const ungroup = () =>
    run('ungroup them', () => ungroupFoods(foods.filter((f) => f.group_id).map((f) => f.id)));
  const moveTo = (meal: Meal) =>
    run('move them', async () => {
      if (foods.length) await updateFoods(foods.map((f) => f.id), { meal });
      await Promise.all(planned.map((p) => updatePlanItem(p.item.id, { meal })));
    });
  const logAgain = () =>
    run('log them again', () =>
      addFood(copyEntries(foods, { date: today(), eaten_at: null })),
    );
  const remove = () =>
    Alert.alert(
      foods.length && planned.length
        ? `Delete ${plural(foods.length, 'food')} and take ${plural(planned.length, 'planned food')} off the plan?`
        : foods.length
          ? `Delete ${plural(foods.length, 'food')}?`
          : `Take ${plural(planned.length, 'planned food')} off the plan?`,
      undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            run('delete them', async () => {
              await Promise.all(foods.map((f) => deleteFood(f.id)));
              if (planned.length) await deletePlanItems(planned.map((p) => p.item.id));
            }),
        },
      ],
    );

  const more = () =>
    showMenu(
      [
        ...(planned.length && foods.length ? [{ label: `Log ${plural(planned.length, 'planned food')}`, onPress: logPlanned }] : []),
        ...(foods.length >= 2 ? [{ label: 'Group as one…', onPress: groupThem }] : []),
        ...(groupIds.length === 1 && foods.every((f) => f.group_id === groupIds[0]) ? [{ label: 'Rename group…', onPress: renameGroup }] : []),
        ...(groupIds.length ? [{ label: groupIds.length === 1 ? 'Ungroup' : 'Ungroup all', onPress: ungroup }] : []),
        ...(foods.length ? [{ label: 'Change day & time', onPress: setTime }] : []),
        ...(timeMode
          ? []
          : [
              {
                label: 'Move to meal…',
                onPress: () => showMenu(slots.map((s) => ({ label: s.label, onPress: () => moveTo(s.key as Meal) })), 'Move to'),
              },
            ]),
        ...(foods.length ? [{ label: date === today() ? 'Log again (copy)' : 'Log again today', onPress: logAgain }] : []),
        ...(foods.length ? [{ label: 'Save to pantry…', onPress: toPantry }] : []),
        { label: planned.length && !foods.length ? 'Remove from plan' : 'Delete', onPress: remove, destructive: true },
      ],
      `${all.length} selected`,
    );

  // The main action: log planned foods if that's all that's picked; otherwise set the time.
  const primary = planned.length && !foods.length
    ? { label: `Log ${planned.length}`, icon: 'check' as const, onPress: logPlanned }
    : { label: 'When', icon: 'clock' as const, onPress: setTime };

  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={`${all.length} selected`}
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
        onPress={selection.stop}
        style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="close" size={20} color={c.text} strokeWidth={2.4} />
      </PressableScale>
      <Text style={{ flex: 1, textAlign: 'center', color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
        {none ? 'Tap foods' : `${all.length} selected`}
      </Text>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="More actions"
        onPress={more}
        disabled={none || busy}
        style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center', opacity: none ? 0.4 : 1 }}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: c.text }} />
          ))}
        </View>
      </PressableScale>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={primary.label === 'When' ? `Change the day and time of ${plural(foods.length, 'food')}` : `Log ${plural(planned.length, 'planned food')}`}
        onPress={primary.onPress}
        disabled={none || busy}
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
        {busy ? (
          <ActivityIndicator color={c.onAccent} />
        ) : (
          <>
            <Icon name={primary.icon} size={18} color={c.onAccent} strokeWidth={2.4} />
            <Text style={{ color: c.onAccent, fontSize: 15, fontWeight: '700' }}>{primary.label}</Text>
          </>
        )}
      </PressableScale>
    </View>
  );
}
