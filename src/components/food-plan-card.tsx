/**
 * Today's food plan: each planned meal (time, name, foods) with one button (Log) to log it all at the
 * planned amounts. Tap a food to change its amount first, or tick it to log just that one.
 * Logged foods move down into Meals.
 */
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { PlannedRow } from '@/components/meal-card';
import { showMenu } from '@/components/menu';
import { PressableScale } from '@/components/pressable-scale';
import { Card, fmt, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatClock } from '@/lib/fasting';
import type { FoodPlanGroup } from '@/lib/food-plan';
import { amountLabel, deletePlanItems, logPlanItem, type PlanItem } from '@/lib/plans';

export function FoodPlanCard({
  date,
  groups,
  readOnly,
  onLog,
  onChanged,
}: {
  date: string;
  groups: FoodPlanGroup[];
  readOnly?: boolean;
  onLog: (item: PlanItem, grams: number, eatenAt: number | null) => void;
  onChanged: () => void;
}) {
  const c = useTheme();
  if (!groups.length) return null;
  const total = groups.reduce((t, g) => t + g.kcal, 0);
  const fromLedger = groups.some((g) => g.fromLedger);
  return (
    <View style={{ gap: Spacing.sm }}>
      <Row style={{ justifyContent: 'space-between', paddingTop: Spacing.md, paddingHorizontal: 4 }}>
        <T variant="title" style={{ fontSize: 20, lineHeight: 25 }}>
          Food plan
        </T>
        <T variant="footnote" color={c.text2} style={{ fontVariant: ['tabular-nums'] }}>
          {fromLedger ? 'From Ledger · ' : ''}≈ {fmt(total)} kcal to go
        </T>
      </Row>
      {groups.map((g) => (
        <PlanMealCard key={g.meal} date={date} group={g} readOnly={readOnly} onLog={onLog} onChanged={onChanged} />
      ))}
    </View>
  );
}

function PlanMealCard({
  date,
  group,
  readOnly,
  onLog,
  onChanged,
}: {
  date: string;
  group: FoodPlanGroup;
  readOnly?: boolean;
  onLog: (item: PlanItem, grams: number, eatenAt: number | null) => void;
  onChanged: () => void;
}) {
  const c = useTheme();
  const [busy, setBusy] = useState(false);
  const ids = group.foods.map((f) => f.item.id);

  async function logMeal() {
    setBusy(true);
    try {
      for (const f of group.foods) await logPlanItem(f.item, f.grams, group.minutes);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      Alert.alert('Couldn’t log it all', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  const more = () =>
    showMenu(
      [
        {
          label: 'Scan what I ate instead',
          onPress: () =>
            router.push({
              pathname: '/scan',
              params: {
                date,
                meal: group.meal,
                replace: ids.join(','),
                planned: group.foods.map((f) => `${f.item.name} ${amountLabel(f.item, f.grams)}`).join(', '),
                plannedKcal: String(group.kcal),
                ...(group.minutes != null ? { time: String(group.minutes) } : {}),
              },
            }),
        },
        {
          label: 'Take it off the plan',
          destructive: true,
          onPress: async () => {
            try {
              await deletePlanItems(ids);
              onChanged();
            } catch (e) {
              Alert.alert('Couldn’t remove it', e instanceof Error ? e.message : String(e));
            }
          },
        },
      ],
      group.name,
    );

  return (
    <Card style={{ paddingRight: Spacing.sm, paddingVertical: Spacing.md, gap: 0 }}>
      <Row gap={Spacing.md} style={{ minHeight: 44, paddingBottom: Spacing.sm }}>
        {group.minutes != null ? (
          <View style={{ paddingHorizontal: 10, height: 30, borderRadius: 15, backgroundColor: c.raised, justifyContent: 'center' }}>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{formatClock(group.minutes)}</Text>
          </View>
        ) : null}
        <View style={{ flexShrink: 1, flexGrow: 1, gap: 1 }}>
          <T variant="headline" numberOfLines={1}>
            {group.name}
          </T>
          <T variant="footnote" numberOfLines={1} color={c.text3} style={{ fontVariant: ['tabular-nums'] }}>
            {group.foods.length} {group.foods.length === 1 ? 'food' : 'foods'} · {fmt(group.kcal)} kcal
          </T>
        </View>
        {readOnly ? null : (
          <>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`More for ${group.name}`}
              onPress={more}
              hitSlop={6}
              style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="more" size={18} color={c.text2} strokeWidth={2.2} />
            </PressableScale>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Log ${group.name}: ${group.foods.map((f) => f.item.name).join(', ')}`}
              onPress={logMeal}
              disabled={busy}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                height: 36,
                paddingHorizontal: 14,
                borderRadius: 18,
                backgroundColor: c.accent,
                opacity: busy ? 0.7 : 1,
              }}>
              {busy ? <ActivityIndicator size="small" color={c.onAccent} /> : <Icon name="check" size={15} color={c.onAccent} strokeWidth={2.6} />}
              <Text style={{ color: c.onAccent, fontSize: 15, fontWeight: '700' }}>Log</Text>
            </PressableScale>
          </>
        )}
      </Row>
      {group.foods.map(({ item, grams }) => (
        <PlannedRow
          key={item.id}
          item={item}
          grams={grams}
          readOnly={readOnly}
          onLog={readOnly ? undefined : () => onLog(item, grams, group.minutes)}
          onChanged={onChanged}
        />
      ))}
    </Card>
  );
}
