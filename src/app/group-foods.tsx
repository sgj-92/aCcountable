import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Overline } from '@/components/sheet';
import { Button, ErrorText, Field, fmt, Loading, Num, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { groupFoods, listFood, ungroupFoods, updateFoods } from '@/lib/api';
import { isValidISODate, today } from '@/lib/dates';
import { suggestGroupName } from '@/lib/food-groups';

/**
 * Group foods as one ("Latte w/ oat milk" = espresso + oat milk), from foods picked on Today
 * (`ids`), or rename or ungroup a group (`group`).
 */
export default function GroupFoodsSheet() {
  const c = useTheme();
  const params = useLocalSearchParams<{ date?: string; ids?: string; group?: string }>();
  const date = params.date && isValidISODate(params.date) ? params.date : today();
  const ids = (params.ids ?? '').split(',').filter(Boolean);
  const group = params.group ?? null;
  const { data, error } = useAsync(async () => {
    const food = await listFood(date, date);
    return group ? food.filter((f) => f.group_id === group) : food.filter((f) => ids.includes(f.id));
  }, `group:${date}:${params.ids}:${group}`);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (!data) return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const current = name ?? (group ? (data[0]?.group_name ?? '') : suggestGroupName(data.map((f) => f.name)));
  const kcal = data.reduce((t, f) => t + f.kcal, 0);
  const sum = (k: 'protein_g' | 'carbs_g' | 'fat_g') => data.reduce((t, f) => t + (f[k] || 0), 0);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setSaveError(null);
    try {
      await fn();
      router.back();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  const save = () =>
    run(() =>
      group
        ? updateFoods(
            data.map((f) => f.id),
            { group_name: current.trim().slice(0, 200) },
          )
        : groupFoods(data, current),
    );

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: group ? 'Group' : 'Group as one' }} />
      <Field
        label="Name"
        value={current}
        onChangeText={setName}
        placeholder="e.g. Latte w/ oat milk"
        autoFocus={!group}
        selectTextOnFocus={!group}
        returnKeyType="done"
        maxLength={200}
      />
      <T variant="footnote">
        Shows as one food on Today, with its calories and macros added up. Tap its arrow to see what’s in it.
      </T>

      <Overline>In it</Overline>
      <View style={{ backgroundColor: c.surface, borderRadius: 16, paddingHorizontal: Spacing.lg, paddingVertical: 4 }}>
        {data.map((f, i) => (
          <Row key={f.id} gap={Spacing.md} style={{ minHeight: 48, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
            <T numberOfLines={1} style={{ flex: 1 }}>
              {f.name}
            </T>
            <Num size="xs" color={c.text2}>
              {fmt(f.kcal)}
            </Num>
          </Row>
        ))}
        <Row gap={Spacing.md} style={{ minHeight: 48, borderTopWidth: 1, borderTopColor: c.line }}>
          <T variant="footnote" style={{ flex: 1, fontVariant: ['tabular-nums'] }}>
            Total · P {fmt(sum('protein_g'))} · C {fmt(sum('carbs_g'))} · F {fmt(sum('fat_g'))}
          </T>
          <Num size="xs">{fmt(kcal)}</Num>
        </Row>
      </View>
      {!group && data.length < 2 ? <T variant="footnote">Pick at least two foods to group.</T> : null}

      <ErrorText message={saveError} />
      <Button
        title={group ? 'Save' : 'Group'}
        size="L"
        onPress={save}
        loading={busy}
        disabled={!current.trim() || (!group && data.length < 2)}
        style={{ marginTop: Spacing.md }}
      />
      {group ? (
        <Button
          title="Ungroup (show each food again)"
          variant="ghost"
          onPress={() => run(() => ungroupFoods(data.map((f) => f.id)))}
          disabled={busy}
        />
      ) : null}
    </Screen>
  );
}
