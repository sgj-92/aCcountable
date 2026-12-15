import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { SessionRow } from '@/components/plan-session-row';
import { Button, Card, ErrorText, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { listSessions } from '@/lib/api';
import { formatDay, today } from '@/lib/dates';
import { getActivePlan, listPlanSessions, syncPlanWithLogged } from '@/lib/training-plan';
import { phaseFor, planEnd, planProgress, planWeek, weekDays, type PlanSession } from '@/lib/training-plan-logic';

/** The training plan from your coach: week by week, each day's sessions and how they went. */
export default function TrainingPlanScreen() {
  const c = useTheme();
  const now = today();
  const { data, error, reload } = useAsync(async () => {
    const plan = await getActivePlan();
    if (!plan) return { plan: null, sessions: [] as PlanSession[] };
    let sessions = await listPlanSessions(plan.id);
    // Training you logged (or Health / WHOOP brought in) ticks off the sessions it did.
    const logged = await listSessions(plan.start_date, now).catch(() => []);
    if (await syncPlanWithLogged(sessions, logged, now).catch(() => 0)) sessions = await listPlanSessions(plan.id);
    return { plan, sessions };
  }, 'training-plan');
  const [weekPick, setWeek] = useState<number | null>(null);

  if (!data) return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const { plan, sessions } = data;
  if (!plan) {
    return (
      <Screen padTop={false}>
        <Stack.Screen options={{ title: 'Training plan' }} />
        <Card hero style={{ gap: Spacing.md }}>
          <T variant="headline">Plan your training with your coach</T>
          <T variant="footnote">
            Tell the coach your goals (say, losing weight and getting better at padel), the days you can train and what you
            enjoy. It sets out 8, 10 or 12 weeks for you, day by day, with the exercises for each session, and adjusts it
            with you as you go.
          </T>
          <Button title="Talk to your coach" onPress={() => router.push('/ai-coach')} />
        </Card>
      </Screen>
    );
  }

  const current = Math.min(Math.max(planWeek(plan, now), 1), plan.weeks);
  const week = weekPick ?? current;
  const phase = phaseFor(plan, week);
  const days = weekDays(plan, sessions, week);
  const progress = planProgress(sessions, now);
  const nowWeek = planWeek(plan, now);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: 'Training plan' }} />
      <Screen padTop={false}>
        <Card hero style={{ gap: Spacing.sm }}>
          <T variant="headline">{plan.name}</T>
          <T variant="footnote">
            {nowWeek < 1
              ? `Starts ${formatDay(plan.start_date)} · ${plan.weeks} weeks`
              : nowWeek > plan.weeks
                ? `Finished ${formatDay(planEnd(plan))}`
                : `Week ${nowWeek} of ${plan.weeks}${phaseFor(plan, nowWeek) ? ` · ${phaseFor(plan, nowWeek)!.name}` : ''} · ends ${formatDay(planEnd(plan))}`}
          </T>
          {progress.due ? (
            <View style={{ gap: 6 }}>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: c.raised, overflow: 'hidden' }}>
                <View style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`, height: 8, backgroundColor: c.good }} />
              </View>
              <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                {progress.done} of {progress.due} sessions so far done · {progress.total} in the plan
              </T>
            </View>
          ) : null}
          {plan.summary ? <T variant="footnote">{plan.summary}</T> : null}
          <Button title="Talk to your coach" variant="secondary" onPress={() => router.push('/ai-coach')} />
        </Card>

        <Row style={{ justifyContent: 'space-between', paddingHorizontal: 4 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous week" disabled={week <= 1} onPress={() => setWeek(week - 1)} hitSlop={10} style={{ opacity: week <= 1 ? 0.3 : 1 }}>
            <Icon name="chevron-left" size={22} color={c.text} />
          </Pressable>
          <View style={{ alignItems: 'center' }}>
            <T style={{ fontWeight: '700' }}>
              Week {week} of {plan.weeks}
            </T>
            {phase ? <T variant="footnote">{phase.name}{phase.focus ? ` · ${phase.focus}` : ''}</T> : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Next week" disabled={week >= plan.weeks} onPress={() => setWeek(week + 1)} hitSlop={10} style={{ opacity: week >= plan.weeks ? 0.3 : 1 }}>
            <Icon name="chevron-right" size={22} color={c.text} />
          </Pressable>
        </Row>

        {days.map((d) => (
          <View key={d.date} style={{ gap: 6 }}>
            <Overline>{d.date === now ? `Today · ${formatDay(d.date)}` : formatDay(d.date)}</Overline>
            {d.sessions.length === 0 ? (
              <T variant="footnote" style={{ paddingHorizontal: 4 }}>
                Rest
              </T>
            ) : (
              d.sessions.map((s) => <SessionRow key={s.id} session={s} />)
            )}
          </View>
        ))}
        {week !== current ? <Button title="Back to this week" variant="ghost" onPress={() => setWeek(null)} style={{ alignSelf: 'center' }} /> : null}
        <Button title="Refresh" variant="ghost" onPress={reload} style={{ alignSelf: 'center' }} />
      </Screen>
    </View>
  );
}
