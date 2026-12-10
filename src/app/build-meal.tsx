import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { minutesOf, TimeField } from '@/components/time-field';
import { Button, Chip, ErrorText, Field, fmt, Num, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useFastingWindow, useMealSlots, useProfile } from '@/hooks/use-profile';
import { useTheme } from '@/hooks/use-theme';
import { deleteFood, listFood, newGroupId, updateFoods, type FoodEntry, type Meal } from '@/lib/api';
import { isValidISODate, today } from '@/lib/dates';
import { formatClock } from '@/lib/fasting';
import { slotForMinutes, SLOT_KEYS } from '@/lib/meals';
import { foodsLeft } from '@/lib/outline-logic';
import { listOutlines, type MealOutline } from '@/lib/outlines';

/**
 * Build a meal from several foods: name it ("Beef mince w/ rice and cheese"), then scan or search
 * each food in turn. They're saved as one group, shown on Today as one row you can open.
 * With `group`, adds to a group that's already logged, or fills a meal listed on the Plan tab
 * (its foods are offered one by one until each is logged).
 */
export default function BuildMealSheet() {
  const c = useTheme();
  const params = useLocalSearchParams<{ date?: string; meal?: string; time?: string; group?: string; name?: string }>();
  const date = params.date && isValidISODate(params.date) ? params.date : today();
  const [groupId] = useState(() => params.group || newGroupId());
  const [name, setName] = useState(params.name ?? '');
  const [timeText, setTimeText] = useState(() => {
    const t = Number(params.time);
    return params.time && Number.isFinite(t) ? formatClock(t) : '';
  });
  const [entries, setEntries] = useState<FoodEntry[]>([]);
  const [outline, setOutline] = useState<MealOutline | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slots = useMealSlots();
  const { profile } = useProfile();
  const fastingWindow = useFastingWindow();

  // Back from scanning or adding a food: show what's in the meal now.
  const load = useCallback(() => {
    Promise.all([listFood(date, date), listOutlines(date).catch(() => [] as MealOutline[])])
      .then(([food, outlines]) => {
        const mine = food.filter((f) => f.group_id === groupId);
        setEntries(mine);
        const listed = outlines.find((o) => o.group_id === groupId) ?? null;
        setOutline(listed);
        if (listed) setName((n) => n || listed.name);
        // Adding to an existing group: start from its time (or the listed meal's).
        const start = mine[0]?.eaten_at ?? listed?.eaten_at;
        if (start != null) setTimeText((t) => t || formatClock(start));
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [date, groupId]);
  useFocusEffect(load);

  const minutes = minutesOf(timeText);
  const at = minutes ?? new Date().getHours() * 60 + new Date().getMinutes();
  const startMeal: Meal = (SLOT_KEYS as readonly string[]).includes(params.meal ?? '') ? (params.meal as Meal) : 'snack';
  const meal: Meal = profile?.meal_mode === 'time' || minutes != null ? (slotForMinutes(slots, at, fastingWindow) as Meal) : startMeal;
  const label = name.trim() || 'Meal';
  const where = { date, meal, time: String(at), group: groupId, groupName: label };
  const kcal = entries.reduce((t, f) => t + f.kcal, 0);
  // Foods listed for this meal on the Plan tab and not logged yet.
  const listedLeft = outline ? foodsLeft(outline.foods, entries).length > 0 : false;
  const sum = (k: 'protein_g' | 'carbs_g' | 'fat_g') => entries.reduce((t, f) => t + (f[k] || 0), 0);

  async function done() {
    if (!entries.length) return router.back();
    setBusy(true);
    try {
      // One name, time and meal for everything in it, so it stays together on Today.
      await updateFoods(
        entries.map((f) => f.id),
        { group_name: label.slice(0, 200), eaten_at: at, meal, date },
      );
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const remove = (f: FoodEntry) =>
    Alert.alert(`Take out ${f.name}?`, 'It’s deleted from your diary.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteFood(f.id).then(load, () => {}) },
    ]);

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: outline && !entries.length ? 'Fill in meal' : params.group ? 'Add to meal' : 'Build a meal' }} />
      <Field
        label="Meal name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Beef mince w/ rice and cheese"
        autoFocus={!params.group}
        returnKeyType="done"
        maxLength={200}
      />
      <TimeField value={timeText} onChange={setTimeText} />

      {entries.length || !listedLeft ? (
        <Overline>{entries.length ? `In it · ${entries.length} food${entries.length === 1 ? '' : 's'}` : 'Add each food'}</Overline>
      ) : null}
      {entries.length ? (
        <View style={{ backgroundColor: c.surface, borderRadius: 16, paddingLeft: Spacing.lg, paddingRight: 4, paddingVertical: 4 }}>
          {entries.map((f, i) => (
            <Row key={f.id} gap={Spacing.sm} style={{ minHeight: 52, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
              <View style={{ flex: 1 }}>
                <T numberOfLines={1}>{f.name}</T>
                <T variant="footnote" numberOfLines={1}>
                  {f.serving ? `${f.serving} · ` : ''}P {fmt(f.protein_g)} · C {fmt(f.carbs_g)} · F {fmt(f.fat_g)}
                </T>
              </View>
              <Num size="xs">{fmt(f.kcal)}</Num>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Take out ${f.name}`}
                onPress={() => remove(f)}
                hitSlop={6}
                style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="close" size={16} color={c.text3} strokeWidth={2.4} />
              </Pressable>
            </Row>
          ))}
          <Row gap={Spacing.md} style={{ minHeight: 48, borderTopWidth: 1, borderTopColor: c.line, paddingRight: 40 }}>
            <T variant="footnote" style={{ flex: 1, fontVariant: ['tabular-nums'] }}>
              Total · P {fmt(sum('protein_g'))} · C {fmt(sum('carbs_g'))} · F {fmt(sum('fat_g'))}
            </T>
            <Num size="xs">{fmt(kcal)}</Num>
          </Row>
        </View>
      ) : listedLeft ? null : (
        <T variant="footnote">Scan or search for each part of the meal: the mince, then the rice, then the cheese. They add up as one meal on Today.</T>
      )}

      {outline ? (() => {
        const left = foodsLeft(outline.foods, entries);
        if (!left.length) return null;
        return (
          <View style={{ gap: Spacing.sm }}>
            <Overline>Still to add</Overline>
            <Row style={{ flexWrap: 'wrap' }}>
              {left.map((f, i) => (
                <Chip
                  key={`${f}${i}`}
                  label={`+ ${f}`}
                  onPress={() => router.push({ pathname: '/food', params: { ...where, q: f } })}
                />
              ))}
            </Row>
            <T variant="footnote">Tap one to find it and weigh what you actually have.</T>
          </View>
        );
      })() : null}

      <Row gap={Spacing.sm}>
        <Button
          title="Scan a food"
          variant="secondary"
          onPress={() => router.push({ pathname: '/scan', params: where })}
          style={{ flex: 1 }}
        />
        <Button
          title="Search for a food"
          variant="secondary"
          onPress={() => router.push({ pathname: '/food', params: where })}
          style={{ flex: 1 }}
        />
      </Row>

      <ErrorText message={error} />
      <Button
        title={entries.length ? `Done · ${fmt(kcal)} kcal` : 'Cancel'}
        variant={entries.length ? 'primary' : 'ghost'}
        size="L"
        onPress={done}
        loading={busy}
        style={{ marginTop: Spacing.md }}
      />
    </Screen>
  );
}
