import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { DemoButton } from '@/components/demo-button';
import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Field, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay } from '@/lib/dates';
import { EXERCISE_GROUPS, EXERCISE_LIBRARY, type ExerciseGroup } from '@/lib/exercise-library';
import { KIND_LABEL, nameKey, searchNames, type ExerciseKind } from '@/lib/workout-logic';
import { addExercises, myExercises } from '@/lib/workouts';

type Pick = { name: string; kind?: ExerciseKind };
type Filter = 'All' | 'Yours' | ExerciseGroup;

/** Adding exercises to a workout: yours first, then a list by body part, or type a new one. */
export default function ExercisePickScreen() {
  const c = useTheme();
  const { workout, from } = useLocalSearchParams<{ workout: string; from?: string }>();
  const { data: mine } = useAsync(myExercises, 'my-exercises');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('All');
  const [picked, setPicked] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const yours = mine ?? [];
  const mineKeys = new Set(yours.map((m) => nameKey(m.name)));
  const isPicked = (name: string) => picked.some((p) => nameKey(p.name) === nameKey(name));
  const toggle = (p: Pick) => setPicked((list) => (isPicked(p.name) ? list.filter((x) => nameKey(x.name) !== nameKey(p.name)) : [...list, p]));

  const q = query.trim();
  const yourMatches = filter === 'All' || filter === 'Yours' ? searchNames(yours, q).slice(0, q ? 20 : 12) : [];
  const library = filter === 'Yours' ? [] : searchNames(EXERCISE_LIBRARY.filter((e) => (filter === 'All' || e.group === filter) && !mineKeys.has(nameKey(e.name))), q);
  const exact = q && [...yours, ...EXERCISE_LIBRARY].some((e) => nameKey(e.name) === nameKey(q));

  function addNew() {
    const name = q.slice(0, 80);
    showMenu(
      (Object.keys(KIND_LABEL) as ExerciseKind[]).map((k) => ({
        label: KIND_LABEL[k],
        onPress: () => {
          toggle({ name, kind: k });
          setQuery('');
        },
      })),
      `How do you record “${name}”?`,
    );
  }

  async function add() {
    if (!picked.length) return;
    setBusy(true);
    setError(null);
    try {
      await addExercises(workout, picked, Number(from) || 0);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const row = (p: Pick, sub: string | null, key: string, i: number) => {
    const on = isPicked(p.name);
    return (
      <Pressable
        key={key}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        onPress={() => toggle(p)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          paddingVertical: 12,
          paddingHorizontal: 4,
          borderTopWidth: i ? 1 : 0,
          borderTopColor: c.line,
          opacity: pressed ? 0.7 : 1,
        })}>
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            borderWidth: 2,
            borderColor: on ? c.accent : c.line,
            backgroundColor: on ? c.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          {on ? <Icon name="check" size={14} color={c.onAccent} strokeWidth={3} /> : null}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontWeight: '600' }}>{p.name}</T>
          {sub ? <T variant="footnote">{sub}</T> : null}
        </View>
        <DemoButton name={p.name} />
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.xl}>
        <Field label="Find an exercise" value={query} onChangeText={setQuery} placeholder="Squat, row, plank…" autoCorrect={false} returnKeyType="search" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.sm }} keyboardShouldPersistTaps="handled">
          {(['All', ...(yours.length ? ['Yours'] : []), ...EXERCISE_GROUPS] as Filter[]).map((f) => (
            <Chip key={f} label={f} active={f === filter} onPress={() => setFilter(f)} />
          ))}
        </ScrollView>

        {q && !exact ? (
          <Card style={{ paddingVertical: 4 }}>
            <Pressable accessibilityRole="button" onPress={addNew} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: 12, paddingHorizontal: 4 }}>
              <Icon name="plus" size={20} color={c.accentText} />
              <T color={c.accentText} style={{ fontWeight: '600', flexShrink: 1 }}>
                Add “{q}” as a new exercise
              </T>
            </Pressable>
          </Card>
        ) : null}

        {yourMatches.length ? (
          <>
            <Overline>Yours</Overline>
            <Card style={{ paddingVertical: 4 }}>
              {yourMatches.map((m, i) => row({ name: m.name, kind: m.kind }, `${KIND_LABEL[m.kind]} · last ${formatDay(m.last)}`, `y-${m.name}`, i))}
            </Card>
          </>
        ) : null}

        {library.length ? (
          <>
            <Overline>{filter === 'All' ? 'Exercises' : filter}</Overline>
            <Card style={{ paddingVertical: 4 }}>
              {library.slice(0, 80).map((e, i) => row({ name: e.name, kind: e.kind }, filter === 'All' ? e.group : null, `l-${e.name}`, i))}
            </Card>
          </>
        ) : null}

        {picked.some((p) => !mineKeys.has(nameKey(p.name)) && !EXERCISE_LIBRARY.some((e) => nameKey(e.name) === nameKey(p.name))) ? (
          <>
            <Overline>New</Overline>
            <Card style={{ paddingVertical: 4 }}>
              {picked
                .filter((p) => !mineKeys.has(nameKey(p.name)) && !EXERCISE_LIBRARY.some((e) => nameKey(e.name) === nameKey(p.name)))
                .map((p, i) => row(p, p.kind ? KIND_LABEL[p.kind] : null, `n-${p.name}`, i))}
            </Card>
          </>
        ) : null}
        <ErrorText message={error} />
      </Screen>
      <SheetFooter>
        <Button
          title={picked.length ? `Add ${picked.length} exercise${picked.length === 1 ? '' : 's'}` : 'Pick exercises to add'}
          size="L"
          onPress={add}
          disabled={!picked.length}
          loading={busy}
        />
      </SheetFooter>
    </View>
  );
}
