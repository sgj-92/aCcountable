import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { Card, fmt, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { assignDayTypes, combineDayTypes, restKcalOf, type DayType } from '@/lib/day-types';
import { activityName } from '@/lib/whoop';

/**
 * "What's today?": pick the day type for a date, or build the day from several
 * ("HIIT + Padel"): tap one, tap more to add them, tap again to take one off. The day's
 * target, meals and training follow (see combineDayTypes). A rest day stands alone.
 * Once the day has one, it folds down to a single line with an Edit button.
 */
export function DayTypePicker({
  date,
  dayTypes,
  selectedIds,
  onChanged,
  title = 'What’s today?',
  half,
}: {
  /** Shares a row with the eating window: collapsed, it's a half-width box; open, it takes the whole row. */
  half?: boolean;
  date: string;
  dayTypes: DayType[];
  /** The day types the date follows, in the order picked. */
  selectedIds: string[];
  onChanged: () => void;
  title?: string;
}) {
  const c = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const chosen = selectedIds.map((id) => dayTypes.find((d) => d.id === id)).filter((d): d is DayType => !!d);
  const selected = combineDayTypes(chosen, restKcalOf(dayTypes));

  const full = half ? ({ width: '100%' } as const) : undefined;

  if (dayTypes.length === 0) {
    return (
      <Card hero style={{ gap: 4, ...full }}>
        <T variant="headline">Set up your day types</T>
        <T variant="footnote">
          Save the days you agreed with your coach (“Rest day”, “Padel day”…) with their targets and meals. Then each morning
          you just pick one and your plan is ready.
        </T>
        <PressableScale
          accessibilityRole="button"
          onPress={() => router.push('/day-types')}
          style={{ alignSelf: 'flex-start', paddingVertical: Spacing.sm }}>
          <T color={c.accentText} style={{ fontWeight: '700' }}>
            Set up day types ›
          </T>
        </PressableScale>
      </Card>
    );
  }

  /** Tapping a day type: a rest day replaces the rest; a training day is added or taken off. */
  function next(dt: DayType | null): DayType[] {
    if (!dt) return [];
    if (dt.sessions.length === 0) return chosen.length === 1 && chosen[0].id === dt.id ? [] : [dt];
    const training = chosen.filter((d) => d.sessions.length > 0);
    return training.some((d) => d.id === dt.id) ? training.filter((d) => d.id !== dt.id) : [...training, dt];
  }

  async function pick(dt: DayType | null) {
    const to = next(dt);
    if (to.map((d) => d.id).join() === chosen.map((d) => d.id).join()) return;
    setBusy(dt?.id ?? 'none');
    try {
      await assignDayTypes(date, to, dayTypes);
      // A training day can be combined with another, so stay open; a rest day (or clearing) is final.
      setEditing(!!dt && dt.sessions.length > 0 && to.length > 0);
      if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
      onChanged();
    } catch (e) {
      Alert.alert('Couldn’t set the day', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const training = selected?.sessions.length
    ? selected.sessions.map((s) => `${activityName(s.whoop_activity, s.activity)} ${s.duration_min}′`).join(' + ')
    : 'no training';

  if (selected && !editing && half) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${selected.name}, ${fmt(selected.kcal)} kcal, ${training}. Change the day type`}
        onPress={() => setEditing(true)}
        style={({ pressed }) => ({
          flexGrow: 1,
          flexBasis: 0,
          minWidth: 150,
          gap: 4,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: 18,
          backgroundColor: pressed ? c.raised : c.surface,
        })}>
        <T numberOfLines={1} style={{ fontWeight: '700', fontSize: 15 }}>
          {selected.name}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
            {fmt(selected.kcal)} kcal
          </T>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
            Edit
          </T>
        </View>
      </Pressable>
    );
  }

  if (selected && !editing) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${selected.name}, ${fmt(selected.kcal)} kcal, ${training}. Change the day type`}
        onPress={() => setEditing(true)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.sm,
          minHeight: 44,
          paddingLeft: Spacing.lg,
          paddingRight: 6,
          borderRadius: 22,
          backgroundColor: pressed ? c.raised : c.surface,
        })}>
        <T numberOfLines={1} style={{ flex: 1, fontVariant: ['tabular-nums'] }}>
          <T style={{ fontWeight: '600' }}>{selected.name}</T>
          <T variant="footnote"> · {fmt(selected.kcal)} kcal</T>
        </T>
        <View style={{ height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: c.raised, justifyContent: 'center' }}>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
            Edit
          </T>
        </View>
      </Pressable>
    );
  }

  return (
    <Card hero style={{ gap: Spacing.sm, paddingVertical: 14, ...full }}>
      <Row style={{ justifyContent: 'space-between', gap: Spacing.md }}>
        <T variant="headline" style={{ flex: 1 }}>
          {title}
        </T>
        <PressableScale accessibilityRole="button" onPress={() => router.push('/day-types')} hitSlop={8}>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
            Edit day types
          </T>
        </PressableScale>
        {selected ? (
          <PressableScale accessibilityRole="button" onPress={() => setEditing(false)} hitSlop={8}>
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '800' }}>
              Done
            </T>
          </PressableScale>
        ) : null}
      </Row>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -Spacing.lg, flexGrow: 0 }}
        contentContainerStyle={{ gap: Spacing.sm, paddingHorizontal: Spacing.lg }}>
        {dayTypes.map((d) => {
          const on = selectedIds.includes(d.id);
          return (
            <PressableScale
              key={d.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, busy: busy === d.id }}
              accessibilityHint={d.sessions.length ? 'Tap more than one training day to combine them' : undefined}
              accessibilityLabel={`${d.name}, ${fmt(d.kcal)} kcal`}
              onPress={() => pick(d)}
              disabled={!!busy}
              style={({ pressed }) => ({
                minHeight: 52,
                paddingHorizontal: 14,
                paddingVertical: 7,
                borderRadius: 16,
                justifyContent: 'center',
                backgroundColor: on ? c.accent : pressed ? c.pressed : c.raised,
              })}>
              {busy === d.id ? (
                <ActivityIndicator color={on ? c.onAccent : c.accentLine} />
              ) : (
                <>
                  <T style={{ fontWeight: '600' }} color={on ? c.onAccent : c.text} numberOfLines={1}>
                    {d.name}
                  </T>
                  <T variant="caption" style={{ fontWeight: '400', fontVariant: ['tabular-nums'] }} color={on ? c.onAccent : c.text2}>
                    {fmt(d.kcal)} kcal
                  </T>
                </>
              )}
            </PressableScale>
          );
        })}
        {selectedIds.length ? (
          <PressableScale
            accessibilityRole="button"
            onPress={() => pick(null)}
            disabled={!!busy}
            style={{ minHeight: 52, paddingHorizontal: 14, borderRadius: 16, justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.text3 }}>
            <T variant="footnote" style={{ fontWeight: '600' }}>
              {busy === 'none' ? '…' : 'Clear'}
            </T>
          </PressableScale>
        ) : null}
      </ScrollView>
      <View>
        <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
          {selected
            ? `${chosen.length > 1 ? `${selected.name}: ${fmt(selected.kcal)} kcal · ` : ''}P ${selected.protein_g} · C ${selected.carbs_g} · F ${selected.fat_g} g · ${training} · ${selected.meals.length} planned foods`
            : 'Pick one, or tap several to build the day (e.g. HIIT + Padel). Its target, meals and training are filled in.'}
        </T>
      </View>
    </Card>
  );
}
