import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Overline } from '@/components/sheet';
import { Tile, TileValue } from '@/components/tiles';
import { Button, Card, ErrorText, fmt, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, today } from '@/lib/dates';
import { byMonth, elapsedMin, fmtMinutes, logStats, totals } from '@/lib/workout-logic';
import { getActiveWorkout, listDoneWorkouts, listPlannedWorkouts, startEmptyWorkout, type WorkoutWithExercises } from '@/lib/workouts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Your training log: how the weeks are going, what's ready to start, and every workout. */
export default function WorkoutsScreen() {
  const c = useTheme();
  const now = today();
  const { data, error } = useAsync(async () => {
    const [active, planned, done] = await Promise.all([getActiveWorkout(), listPlannedWorkouts(), listDoneWorkouts(300)]);
    return { active, planned, done };
  }, 'workouts');
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  if (!data) return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  const { active, planned, done } = data;
  const minutes = (w: WorkoutWithExercises) => elapsedMin(w.started_at, w.ended_at);
  const stats = logStats(
    done.map((w) => ({ date: w.date, minutes: minutes(w) })),
    now,
  );
  const open = (id: string) => router.push({ pathname: '/workout', params: { id } });

  async function startEmpty() {
    setBusy(true);
    setStartError(null);
    try {
      open(await startEmptyWorkout(now));
    } catch (e) {
      setStartError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen padTop={false}>
      <Row gap={Spacing.sm}>
        <Tile overline="This week">
          <TileValue value={String(stats.thisWeek)} unit={stats.minutesThisWeek ? fmtMinutes(stats.minutesThisWeek) : undefined} />
        </Tile>
        <Tile overline="This month">
          <TileValue value={String(stats.thisMonth)} />
        </Tile>
        <Tile overline="Streak">
          <TileValue value={String(stats.streakWeeks)} unit={stats.streakWeeks === 1 ? 'week' : 'weeks'} />
        </Tile>
      </Row>

      {active ? (
        <Pressable accessibilityRole="button" onPress={() => open(active.id)}>
          <Card style={{ gap: 4, borderWidth: 2, borderColor: c.accentLine }}>
            <T variant="caption" color={c.accentText} style={{ fontWeight: '700' }}>
              UNDER WAY
            </T>
            <T variant="headline">{active.title}</T>
            <T variant="footnote">Started {active.started_at ? fmtMinutes(elapsedMin(active.started_at, null) ?? 0) : ''} ago · tap to carry on</T>
          </Card>
        </Pressable>
      ) : (
        <Button title="Start an empty workout" icon="+" onPress={startEmpty} loading={busy} />
      )}
      <ErrorText message={startError} />

      {planned.length ? (
        <>
          <Overline>Ready to start</Overline>
          {planned.map((w) => (
            <Pressable key={w.id} accessibilityRole="button" onPress={() => open(w.id)}>
              <Card style={{ gap: 4 }}>
                <T style={{ fontWeight: '600' }}>{w.title}</T>
                <T variant="footnote">
                  {formatDay(w.date)} · {w.plan.length} exercise{w.plan.length === 1 ? '' : 's'}
                  {w.source === 'coach' ? ' · from your coach' : ''}
                </T>
              </Card>
            </Pressable>
          ))}
        </>
      ) : null}

      {done.length ? (
        byMonth(done).map((g) => (
          <View key={g.month} style={{ gap: Spacing.sm }}>
            <Overline>{`${MONTHS[Number(g.month.slice(5)) - 1]} ${g.month.slice(0, 4)} · ${g.items.length}`}</Overline>
            {g.items.map((w) => {
              const t = totals(w.exercises);
              const m = minutes(w);
              return (
                <Pressable key={w.id} accessibilityRole="button" onPress={() => open(w.id)} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                  <Card style={{ gap: 4 }}>
                    <Row style={{ justifyContent: 'space-between' }} gap={Spacing.sm}>
                      <T style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
                        {w.title}
                      </T>
                      <T variant="footnote">{formatDay(w.date)}</T>
                    </Row>
                    <T variant="footnote">
                      {[m ? fmtMinutes(m) : null, `${t.exercises} exercise${t.exercises === 1 ? '' : 's'}`, `${t.setsDone} sets`, t.volumeKg ? `${fmt(t.volumeKg)} kg` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </T>
                    {w.exercises.length ? (
                      <T variant="footnote" numberOfLines={1}>
                        {w.exercises.map((e) => e.name).join(', ')}
                      </T>
                    ) : null}
                  </Card>
                </Pressable>
              );
            })}
          </View>
        ))
      ) : (
        <Card style={{ gap: Spacing.sm }}>
          <T variant="headline">No workouts logged yet</T>
          <T variant="footnote">
            Start one here, start a session from your plan, or ask your coach for a workout. Each set you tick is kept, so your history and
            records build up as you go.
          </T>
        </Card>
      )}
    </Screen>
  );
}
