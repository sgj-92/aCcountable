import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Tile, TileValue } from '@/components/tiles';
import { Button, Card, Chip, ErrorText, Field, fmt, Loading, Row, Screen, Segmented, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { ACTIVITY_LABELS, type Activity, type Intensity } from '@/lib/nutrition';
import { elapsedMin, fmtSet, intensityFrom, keepDone, nameKey, records, setRecords, totals } from '@/lib/workout-logic';
import { finishWorkout, getWorkout, historyByName } from '@/lib/workouts';

const ACTIVITIES: Activity[] = ['strength', 'hiit', 'run', 'cycle', 'row', 'swim', 'walk', 'yoga', 'sport', 'other'];

/** Finishing a workout: what you did, any records, how long and how hard, then save. */
export default function WorkoutFinishScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error: loadError } = useAsync(async () => {
    const w = await getWorkout(id);
    const history = await historyByName(
      w.exercises.map((e) => e.name),
      w.id,
    );
    return { w, history };
  }, `workout-finish:${id}`);
  const [minutes, setMinutes] = useState<string | null>(null);
  const [intensity, setIntensity] = useState<Intensity | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return <Screen padTop={false}>{loadError ? <ErrorText message={loadError} /> : <Loading />}</Screen>;
  const { w, history } = data;
  // What gets saved: the ticked sets, and the exercises that have any.
  const { keep, dropped } = keepDone(w.exercises);
  const sum = totals(keep);
  const timed = elapsedMin(w.started_at, null);
  // Past 4 hours it was probably left running: suggest what was planned instead.
  const suggested = timed && timed <= 240 ? timed : (w.planned_min ?? timed ?? 45);
  const mins = minutes ?? String(suggested);
  const minsN = Number(mins);
  const valid = Number.isFinite(minsN) && minsN >= 1 && minsN <= 1440;
  const level = intensity ?? intensityFrom(w.exercises, w.intensity);
  const kind = activity ?? w.activity;

  const prs = w.exercises.flatMap((e) => {
    const past = history.get(nameKey(e.name)) ?? [];
    let best = records(past);
    const out: string[] = [];
    for (const s of e.sets) {
      const m = setRecords(s, e.kind, best, past.length > 0);
      if (m.length) out.push(`${e.name}: ${fmtSet(s, e.kind)} (${m.join(', ').toLowerCase()})`);
      if (s.done && !s.warmup) best = records([...past, { sets: e.sets.slice(0, e.sets.indexOf(s) + 1) }]);
    }
    return out.slice(-1);
  });

  async function save() {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const started = w.started_at ? new Date(w.started_at) : null;
      const startTime = started ? `${String(started.getHours()).padStart(2, '0')}:${String(started.getMinutes()).padStart(2, '0')}` : null;
      await finishWorkout({ ...w, activity: kind }, { minutes: minsN, intensity: level, notes: notes?.trim() || null, startTime });
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.xl}>
        <Card hero style={{ gap: Spacing.xs }}>
          <T variant="headline">{w.title}</T>
          <T variant="footnote">
            {sum.exercises} exercise{sum.exercises === 1 ? '' : 's'} · {sum.setsDone} set{sum.setsDone === 1 ? '' : 's'}
            {sum.volumeKg ? ` · ${fmt(sum.volumeKg)} kg lifted` : ''}
          </T>
        </Card>

        {prs.length ? (
          <Card style={{ gap: Spacing.xs, backgroundColor: c.warnBg }}>
            <T style={{ fontWeight: '700' }} color={c.warn}>
              New records
            </T>
            {prs.map((p) => (
              <T key={p} variant="footnote" color={c.text}>
                {p}
              </T>
            ))}
          </Card>
        ) : null}

        <Row gap={Spacing.sm}>
          <Tile overline="SETS">
            <TileValue value={String(sum.setsDone)} />
          </Tile>
          <Tile overline="VOLUME">
            <TileValue value={sum.volumeKg ? fmt(sum.volumeKg) : '–'} unit={sum.volumeKg ? 'kg' : undefined} />
          </Tile>
        </Row>

        {dropped ? (
          <T variant="footnote" style={{ paddingHorizontal: 4 }}>
            {dropped} set{dropped === 1 ? '' : 's'} you didn’t tick won’t be saved.
          </T>
        ) : null}

        <Field
          label="How long did it take? (minutes)"
          value={mins}
          onChangeText={(t) => setMinutes(t.replace(/[^\d]/g, '').slice(0, 4))}
          keyboardType="number-pad"
          error={valid ? null : 'Between 1 and 1440 minutes.'}
          hint={timed && timed > 240 ? 'The timer ran for over 4 hours, so this is what was planned. Change it if need be.' : undefined}
        />

        <Overline>How hard was it?</Overline>
        <Segmented
          options={[
            { label: 'Easy', value: 'easy' },
            { label: 'Moderate', value: 'moderate' },
            { label: 'Hard', value: 'hard' },
          ]}
          value={level}
          onChange={setIntensity}
        />

        <Overline>Log it as</Overline>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
          {ACTIVITIES.map((a) => (
            <Chip key={a} label={ACTIVITY_LABELS[a]} active={a === kind} onPress={() => setActivity(a)} />
          ))}
        </View>

        <Field
          label="How did it go? (optional)"
          value={notes ?? w.notes ?? ''}
          onChangeText={(t) => setNotes(t.slice(0, 2000))}
          multiline
          placeholder="Felt strong, left knee a bit sore…"
          style={{ minHeight: 90 }}
        />
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          Saving logs it as training for the day, so your targets count it
          {w.plan_session_id ? ', and ticks it off in your plan' : ''}.
        </T>
        <ErrorText message={error} />
      </Screen>
      <SheetFooter>
        <Button title="Save workout" size="L" onPress={save} loading={busy} disabled={!valid} />
      </SheetFooter>
    </View>
  );
}
