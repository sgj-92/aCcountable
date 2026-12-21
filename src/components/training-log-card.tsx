import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Button, Card, ErrorText, fmt, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDay, today } from '@/lib/dates';
import { getActivePlan, listPlanSessions } from '@/lib/training-plan';
import type { PlanSession } from '@/lib/training-plan-logic';
import { elapsedMin, fmtMinutes, totals } from '@/lib/workout-logic';
import {
  getActiveWorkout,
  listDoneWorkouts,
  listPlannedWorkouts,
  startEmptyWorkout,
  workoutForPlanSession,
  workoutsFor,
  type WorkoutWithExercises,
} from '@/lib/workouts';

const open = (id: string) => router.push({ pathname: '/workout', params: { id } });

/**
 * The training log on the Plan tab: a workout under way, what's ready to start today (from your
 * plan or the coach), a way to start your own, and your last couple of workouts.
 */
export function TrainingLogCard({ refreshKey }: { refreshKey: number }) {
  const c = useTheme();
  const now = today();
  const { data } = useAsync(async () => {
    const [active, planned, recent, plan] = await Promise.all([getActiveWorkout(), listPlannedWorkouts(), listDoneWorkouts(2), getActivePlan().catch(() => null)]);
    const sessions = plan ? await listPlanSessions(plan.id, now, now).catch(() => [] as PlanSession[]) : [];
    const due = sessions.filter((s) => s.status === 'planned' && s.exercises.length);
    const made = await workoutsFor(
      'plan_session_id',
      due.map((s) => s.id),
    );
    return { active, planned: planned.filter((w) => w.date <= addDays(now, 6)), recent, due, made };
  }, `training-log:${refreshKey}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setError(null);
    try {
      open(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const active = data?.active;
  const ready = [
    ...(data?.due ?? [])
      .filter((s) => !data?.made.some((w) => w.plan_session_id === s.id && w.status !== 'planned'))
      .map((s) => ({ key: s.id, title: s.title, sub: `Today in your plan · ${s.exercises.length} exercises`, go: () => workoutForPlanSession(s, now) })),
    ...(data?.planned ?? []).map((w) => ({
      key: w.id,
      title: w.title,
      sub: `${w.date <= now ? 'Today' : formatDay(w.date)} · ${w.plan.length} exercises${w.source === 'coach' ? ' · from your coach' : ''}`,
      go: async () => w.id,
    })),
  ];

  return (
    <Card style={{ gap: Spacing.md }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="headline">Training log</T>
        <Pressable accessibilityRole="button" onPress={() => router.push('/workouts')} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <T color={c.accentText} style={{ fontWeight: '600' }}>
            History
          </T>
          <Icon name="chevron-right" size={16} color={c.accentText} />
        </Pressable>
      </Row>

      {active ? (
        <Pressable accessibilityRole="button" onPress={() => open(active.id)}>
          <View style={{ borderRadius: 16, borderWidth: 2, borderColor: c.accentLine, padding: Spacing.md, gap: 2 }}>
            <T variant="caption" color={c.accentText} style={{ fontWeight: '700' }}>
              UNDER WAY · {fmtMinutes(elapsedMin(active.started_at, null) ?? 0)}
            </T>
            <T style={{ fontWeight: '600' }}>{active.title}</T>
            <T variant="footnote">Tap to carry on</T>
          </View>
        </Pressable>
      ) : null}

      {!active
        ? ready.map((r) => (
            <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T style={{ fontWeight: '600' }}>{r.title}</T>
                <T variant="footnote">{r.sub}</T>
              </View>
              <Button title="Start" size="S" onPress={() => run(r.key, r.go)} loading={busy === r.key} disabled={!!busy} />
            </View>
          ))
        : null}

      {!active ? <Button title="Start your own workout" variant="secondary" icon="+" onPress={() => run('empty', () => startEmptyWorkout(now))} loading={busy === 'empty'} disabled={!!busy} /> : null}
      <ErrorText message={error} />

      {data?.recent.length ? (
        <View style={{ gap: Spacing.sm }}>
          <T variant="caption" color={c.text3} style={{ fontWeight: '700' }}>
            RECENT
          </T>
          {data.recent.map((w) => (
            <Recent key={w.id} w={w} />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function Recent({ w }: { w: WorkoutWithExercises }) {
  const t = totals(w.exercises);
  const m = elapsedMin(w.started_at, w.ended_at);
  return (
    <Pressable accessibilityRole="button" onPress={() => open(w.id)} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, gap: 2 })}>
      <Row style={{ justifyContent: 'space-between' }} gap={Spacing.sm}>
        <T style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
          {w.title}
        </T>
        <T variant="footnote">{formatDay(w.date)}</T>
      </Row>
      <T variant="footnote" numberOfLines={1}>
        {[m ? fmtMinutes(m) : null, `${t.setsDone} sets`, t.volumeKg ? `${fmt(t.volumeKg)} kg` : null].filter(Boolean).join(' · ')}
      </T>
    </Pressable>
  );
}

/** A slim "workout under way" bar for Today, so it's one tap back to it. Nothing when there isn't one. */
export function ActiveWorkoutBanner() {
  const c = useTheme();
  const { data: active } = useAsync(getActiveWorkout, 'active-workout');
  if (!active) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Workout under way: ${active.title}. Carry on.`}
      onPress={() => open(active.id)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        padding: Spacing.md,
        borderRadius: 18,
        backgroundColor: pressed ? c.accentPressed : c.accent,
      })}>
      <Icon name="stopwatch" size={20} color={c.onAccent} />
      <View style={{ flex: 1 }}>
        <T color={c.onAccent} style={{ fontWeight: '700' }} numberOfLines={1}>
          {active.title} · {fmtMinutes(elapsedMin(active.started_at, null) ?? 0)}
        </T>
        <T variant="footnote" color={c.onAccent}>
          Workout under way · tap to carry on
        </T>
      </View>
      <Icon name="chevron-right" size={18} color={c.onAccent} />
    </Pressable>
  );
}
