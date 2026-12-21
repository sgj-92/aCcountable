import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';

import { DemoButton } from '@/components/demo-button';
import { ExerciseBlock } from '@/components/exercise-block';
import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { RestTimer } from '@/components/rest-timer';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Tile, TileValue } from '@/components/tiles';
import { Button, Card, ErrorText, fmt, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, formatLongDay, today } from '@/lib/dates';
import { ACTIVITY_LABELS } from '@/lib/nutrition';
import { cancelRestAlert, scheduleRestAlert } from '@/lib/rest-alert';
import {
  clock,
  elapsedMin,
  fmtMinutes,
  fmtSet,
  KIND_LABEL,
  nameKey,
  totals,
  type ExerciseKind,
  type WorkoutExercise,
  type WorkoutSet,
} from '@/lib/workout-logic';
import {
  cancelWorkout,
  deleteWorkout,
  getWorkout,
  historyByName,
  removeExercise,
  reorderExercises,
  repeatWorkout,
  saveExercise,
  startWorkout,
  updateWorkout,
} from '@/lib/workouts';

const REST_KEY = 'rest-seconds';
const REST_CHOICES = [30, 45, 60, 90, 120, 150, 180, 240];
type Patch = Partial<Pick<WorkoutExercise, 'sets' | 'notes' | 'kind'>>;

/**
 * A workout in your training log. Ready to start (from the coach): what's planned and Start.
 * Under way: each exercise's sets to fill in and tick, a rest timer, and Finish. Done: what you
 * did, to look back on or do again.
 */
/** When a rest of `sec` seconds started now ends (ms). */
const secondsFromNow = (sec: number) => Date.now() + sec * 1000;

export default function WorkoutScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error: loadError, reload } = useAsync(async () => {
    const w = await getWorkout(id);
    const names = w.status === 'planned' ? w.plan.map((e) => e.name) : w.exercises.map((e) => e.name);
    const history = await historyByName(names, w.id);
    // A finished workout is compared with what came before it, not after.
    if (w.status === 'done') for (const [k, list] of history) history.set(k, list.filter((e) => e.date <= w.date));
    return { w, history };
  }, `workout:${id}`);

  // Your edits, shown straight away and saved a moment later (kept per status, so finishing,
  // which trims unticked sets, shows what was saved).
  const [edits, setEdits] = useState<{ status: string; rows: Record<string, WorkoutExercise> }>({ status: '', rows: {} });
  const pending = useRef(new Map<string, Patch>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [restSec, setRestSec] = useState(90);
  const [rest, setRest] = useState<{ endsAt: number; total: number; next: string | null } | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(REST_KEY)
      .then((v) => v && setRestSec(Number(v) || 90))
      .catch(() => {});
  }, []);

  const flush = useCallback(async (exId: string) => {
    const t = timers.current.get(exId);
    if (t) clearTimeout(t);
    timers.current.delete(exId);
    const patch = pending.current.get(exId);
    if (!patch) return;
    pending.current.delete(exId);
    try {
      await saveExercise(exId, patch);
    } catch (e) {
      setError(`Couldn’t save that: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);
  const flushAll = useCallback(() => Promise.all([...pending.current.keys()].map(flush)), [flush]);

  // Save on leaving the screen (or the app closing it).
  useFocusEffect(
    useCallback(() => {
      return () => {
        flushAll();
      };
    }, [flushAll]),
  );

  const w = data?.w;
  const active = w?.status === 'active';
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  useEffect(() => () => void cancelRestAlert(), []);

  const endRest = useCallback(() => {
    setRest(null);
    cancelRestAlert();
  }, []);

  if (!data || !w) return <Screen padTop={false}>{loadError ? <ErrorText message={loadError} /> : <Loading />}</Screen>;
  const { history } = data;
  const rows = edits.status === w.status ? edits.rows : {};
  const exercises = w.exercises.map((e) => rows[e.id] ?? e);
  const editable = w.status !== 'planned';
  const sum = totals(exercises);
  const historyOf = (name: string) => history.get(nameKey(name)) ?? [];

  function change(ex: WorkoutExercise, patch: Patch) {
    setEdits((prev) => ({ status: w!.status, rows: { ...(prev.status === w!.status ? prev.rows : {}), [ex.id]: { ...ex, ...patch } } }));
    pending.current.set(ex.id, { ...pending.current.get(ex.id), ...patch });
    const t = timers.current.get(ex.id);
    if (t) clearTimeout(t);
    timers.current.set(
      ex.id,
      setTimeout(() => flush(ex.id), 700),
    );
  }

  /** What's next after a set: the next unticked set, anywhere in the workout. */
  function nextUp(ex: WorkoutExercise, sets: WorkoutSet[]): string | null {
    const list = exercises.map((e) => (e.id === ex.id ? { ...e, sets } : e));
    for (const e of list.slice(list.findIndex((e) => e.id === ex.id))) {
      const s = e.sets.find((x) => !x.done);
      if (s) return `${e.name}${fmtSet(s, e.kind) !== '–' ? ` · ${fmtSet(s, e.kind)}` : ''}`;
    }
    for (const e of list) {
      const s = e.sets.find((x) => !x.done);
      if (s) return e.name;
    }
    return null;
  }

  function ticked(ex: WorkoutExercise, sets: WorkoutSet[], marks: string[]) {
    if (marks.length && Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (!active) return;
    const next = nextUp(ex, sets);
    if (!next) return endRest(); // that was the last set
    setRest({ endsAt: secondsFromNow(restSec), total: restSec, next });
    scheduleRestAlert(restSec, next);
  }

  function adjustRest(delta: number) {
    setRest((r) => {
      if (!r) return r;
      const endsAt = Math.max(Date.now() + 1000, r.endsAt + delta * 1000);
      const left = Math.round((endsAt - Date.now()) / 1000);
      scheduleRestAlert(left, r.next);
      return { ...r, endsAt, total: Math.max(r.total, left) };
    });
    const next = Math.min(600, Math.max(15, restSec + delta));
    setRestSec(next);
    AsyncStorage.setItem(REST_KEY, String(next)).catch(() => {});
  }

  async function act(fn: () => Promise<unknown>, then?: () => void) {
    setBusy(true);
    setError(null);
    try {
      await flushAll();
      await fn();
      then?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    act(
      () => startWorkout(w, today()),
      () => {
        if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        reload();
      },
    );

  const addExercise = () =>
    act(async () => {
      router.push({ pathname: '/exercise-pick', params: { workout: w.id, from: String(exercises.length) } });
    });

  const finish = () => act(async () => router.push({ pathname: '/workout-finish', params: { id: w.id } }));

  function rename() {
    const go = (t: string | null | undefined) => {
      const title = t?.trim();
      if (title) act(() => updateWorkout(w!.id, { title: title.slice(0, 80) }), reload);
    };
    if (Platform.OS === 'ios') Alert.prompt('Rename this workout', undefined, go, 'plain-text', w!.title);
    else if (Platform.OS === 'web') go(window.prompt('Rename this workout', w!.title));
  }

  function more() {
    const restLabel = `Rest between sets: ${clock(restSec)}`;
    showMenu(
      [
        ...(Platform.OS !== 'android' ? [{ label: 'Rename', onPress: rename }] : []),
        ...(active
          ? [
              { label: 'Add an exercise', onPress: addExercise },
              {
                label: restLabel,
                onPress: () =>
                  showMenu(
                    REST_CHOICES.map((s) => ({
                      label: `${clock(s)}${s === restSec ? ' ✓' : ''}`,
                      onPress: () => {
                        setRestSec(s);
                        AsyncStorage.setItem(REST_KEY, String(s)).catch(() => {});
                      },
                    })),
                    'Rest between sets',
                  ),
              },
              {
                label: w!.source === 'coach' ? 'Stop · put it back as planned' : 'Cancel workout',
                destructive: true,
                onPress: () =>
                  Alert.alert(
                    w!.source === 'coach' ? 'Stop this workout?' : 'Cancel this workout?',
                    w!.source === 'coach' ? 'What you’ve ticked so far isn’t kept. It stays in your log, ready to start again.' : 'Nothing from it is kept.',
                    [
                      { text: 'Keep going', style: 'cancel' },
                      { text: w!.source === 'coach' ? 'Stop' : 'Cancel workout', style: 'destructive', onPress: () => act(() => cancelWorkout(w!), () => router.back()) },
                    ],
                  ),
              },
            ]
          : []),
        ...(w!.status === 'done'
          ? [
              { label: 'Do this again', onPress: again },
              {
                label: 'Delete workout',
                destructive: true,
                onPress: () =>
                  Alert.alert('Delete this workout?', 'It comes off that day’s training too.', [
                    { text: 'Keep it', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => act(() => deleteWorkout(w!), () => router.back()) },
                  ]),
              },
            ]
          : []),
        ...(w!.status === 'planned'
          ? [
              {
                label: 'Take it out of my log',
                destructive: true,
                onPress: () => act(() => deleteWorkout(w!), () => router.back()),
              },
            ]
          : []),
      ],
      w!.title,
    );
  }

  const again = () =>
    act(async () => {
      const newId = await repeatWorkout({ ...w, exercises }, today());
      router.replace({ pathname: '/workout', params: { id: newId } });
    });

  function exerciseMenu(ex: WorkoutExercise, i: number) {
    showMenu(
      [
        ...(ex.notes == null ? [{ label: 'Add a note', onPress: () => change(ex, { notes: '' }) }] : []),
        {
          label: `Record as: ${KIND_LABEL[ex.kind]}`,
          onPress: () =>
            showMenu(
              (Object.keys(KIND_LABEL) as ExerciseKind[]).map((k) => ({ label: `${KIND_LABEL[k]}${k === ex.kind ? ' ✓' : ''}`, onPress: () => change(ex, { kind: k }) })),
              'Record it as',
            ),
        },
        ...(i > 0 ? [{ label: 'Move up', onPress: () => move(i, -1) }] : []),
        ...(i < exercises.length - 1 ? [{ label: 'Move down', onPress: () => move(i, 1) }] : []),
        { label: 'See history', onPress: () => router.push({ pathname: '/exercise', params: { name: ex.name } }) },
        {
          label: 'Remove exercise',
          destructive: true,
          onPress: () => act(() => removeExercise(ex.id), reload),
        },
      ],
      ex.name,
    );
  }

  const move = (i: number, d: number) =>
    act(async () => {
      const ids = exercises.map((e) => e.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      await reorderExercises(ids);
      reload();
    });

  const minutes = w.status === 'done' ? elapsedMin(w.started_at, w.ended_at) : null;
  const elapsed = active && w.started_at ? Math.max(0, (now - Date.parse(w.started_at)) / 1000) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          title: w.status === 'planned' ? 'Ready to start' : active ? 'Workout' : formatDay(w.date),
          headerRight: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={more} hitSlop={10}>
              <Icon name="more" size={22} color={c.text} />
            </Pressable>
          ),
        }}
      />
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.xl + (rest ? 130 : 0)}>
        <Card hero style={{ gap: Spacing.sm }}>
          <T variant="headline">{w.title}</T>
          <T variant="footnote">
            {[
              w.status === 'planned' ? `For ${formatLongDay(w.date)}` : formatLongDay(w.date),
              ACTIVITY_LABELS[w.activity],
              w.status === 'planned' && w.planned_min ? `about ${fmtMinutes(w.planned_min)}` : null,
              w.source === 'coach' ? 'from your coach' : w.source === 'plan' ? 'from your plan' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </T>
          {w.focus ? <T color={c.text}>{w.focus}</T> : null}
          {w.status === 'done' && w.notes ? <T variant="footnote">“{w.notes}”</T> : null}
        </Card>

        {w.status !== 'planned' ? (
          <Row gap={Spacing.sm}>
            <Tile overline="TIME">
              <TileValue value={active ? clock(elapsed) : minutes ? fmtMinutes(minutes) : '–'} />
            </Tile>
            <Tile overline="SETS">
              <TileValue value={active ? `${sum.setsDone}/${sum.setsTotal}` : String(sum.setsDone)} />
            </Tile>
            <Tile overline="VOLUME">
              <TileValue value={sum.volumeKg ? fmt(sum.volumeKg) : '–'} unit={sum.volumeKg ? 'kg' : undefined} />
            </Tile>
          </Row>
        ) : null}

        {w.status === 'planned' ? (
          <>
            <Overline>{`The plan · ${w.plan.length} exercise${w.plan.length === 1 ? '' : 's'}`}</Overline>
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              {w.plan.map((e, i) => {
                const last = historyOf(e.name)[0];
                return (
                  <View key={i} style={{ flexDirection: 'row', gap: Spacing.md, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.line, alignItems: 'flex-start' }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <T style={{ fontWeight: '600' }}>{e.name}</T>
                      {e.detail ? <T variant="footnote" color={c.training}>{e.detail}</T> : null}
                      {e.notes ? <T variant="footnote">{e.notes}</T> : null}
                      {last ? <T variant="footnote">Last time: {fmtSetsShort(last.sets, last.kind)}</T> : null}
                    </View>
                    <DemoButton name={e.name} />
                  </View>
                );
              })}
            </Card>
            <T variant="footnote" style={{ paddingHorizontal: 4 }}>
              Starting it fills in each exercise’s sets, with the weights you used last time.
            </T>
          </>
        ) : exercises.length ? (
          exercises.map((e, i) => (
            <ExerciseBlock
              key={e.id}
              exercise={e}
              history={historyOf(e.name)}
              editable={editable}
              onSets={(sets) => change(e, { sets })}
              onTicked={(sets, marks) => ticked(e, sets, marks)}
              onMenu={() => exerciseMenu(e, i)}
              onNotes={(notes) => change(e, { notes })}
            />
          ))
        ) : (
          <Card style={{ gap: Spacing.sm, alignItems: 'flex-start' }}>
            <T variant="headline">Add your first exercise</T>
            <T variant="footnote">Pick from the ones you’ve done before or the list, or type your own.</T>
          </Card>
        )}

        {active ? <Button title="Add an exercise" icon="+" variant="secondary" onPress={addExercise} disabled={busy} /> : null}
        <ErrorText message={error} />
      </Screen>

      <SheetFooter>
        {rest ? <RestTimer endsAt={rest.endsAt} total={rest.total} next={rest.next} onAdjust={adjustRest} onSkip={endRest} onDone={endRest} /> : null}
        {w.status === 'planned' ? (
          <Button title="Start workout" size="L" onPress={start} loading={busy} />
        ) : active ? (
          <Button title={sum.setsDone ? 'Finish workout' : 'Finish'} size="L" onPress={finish} disabled={busy || !sum.setsDone} />
        ) : (
          <Button title="Do this again" size="L" variant="secondary" onPress={again} loading={busy} />
        )}
      </SheetFooter>
    </View>
  );
}

function fmtSetsShort(sets: WorkoutSet[], kind: ExerciseKind) {
  const done = sets.filter((s) => s.done && !s.warmup);
  return done.map((s) => fmtSet(s, kind)).join(', ') || '–';
}
