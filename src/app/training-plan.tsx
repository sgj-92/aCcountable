import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { SessionRow } from '@/components/plan-session-row';
import { StatusPill } from '@/components/tiles';
import { Button, Card, ErrorText, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { listSessions } from '@/lib/api';
import { formatDay, today } from '@/lib/dates';
import { discardDraftPlan, getActivePlan, getDraftPlan, listPlanSessions, startDraftPlan, syncPlanWithLogged } from '@/lib/training-plan';
import { phaseFor, planEnd, planProgress, planWeek, weekDays, type PlanSession, type TrainingPlan } from '@/lib/training-plan-logic';

/**
 * The training plan from your coach: week by week, each day's sessions and how they went.
 * With `draft=1` (or when the only plan is a draft) it shows the draft you're still talking
 * through, which isn't on your calendar until you start it.
 */
export default function TrainingPlanScreen() {
  const c = useTheme();
  const now = today();
  const { draft: draftParam } = useLocalSearchParams<{ draft?: string }>();
  const { data, error, reload } = useAsync(async () => {
    const [plan, draft] = await Promise.all([getActivePlan(), getDraftPlan()]);
    if (draft && (draftParam === '1' || !plan)) {
      return { plan: draft, sessions: await listPlanSessions(draft.id), isDraft: true, draft, active: plan };
    }
    if (!plan) return { plan: null, sessions: [] as PlanSession[], isDraft: false, draft, active: plan };
    let sessions = await listPlanSessions(plan.id);
    // Training you logged (or Health / WHOOP brought in) ticks off the sessions it did.
    const logged = await listSessions(plan.start_date, now).catch(() => []);
    if (await syncPlanWithLogged(sessions, logged, now).catch(() => 0)) sessions = await listPlanSessions(plan.id);
    return { plan, sessions, isDraft: false, draft, active: plan };
  }, `training-plan:${draftParam ?? ''}`);
  const [weekPick, setWeek] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (!data) return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const { plan, sessions, isDraft, draft, active } = data;
  if (!plan) {
    return (
      <Screen padTop={false}>
        <Stack.Screen options={{ title: 'Training plan' }} />
        <Card hero style={{ gap: Spacing.md }}>
          <T variant="headline">Plan your training with your coach</T>
          <T variant="footnote">
            Talk it through with the coach like you would in a chat: your goals (say, losing weight and getting better at
            padel), the days you can train and what you enjoy. When it knows enough it drafts 8, 10 or 12 weeks, day by
            day, with the exercises for each session. Keep shaping the draft together; nothing goes on your calendar until
            you start it.
          </T>
          <Button title="Talk to your coach" onPress={() => router.push('/ai-coach')} />
        </Card>
      </Screen>
    );
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const start = () => {
    const go = () =>
      run(async () => {
        await startDraftPlan(now);
        router.replace('/training-plan');
      });
    if (!active) return go();
    Alert.alert('Start this plan?', `It takes over from “${active.name}” from the day it starts. What you’ve already done stays in your history.`, [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Start', onPress: go },
    ]);
  };
  const discard = () =>
    Alert.alert('Throw the draft away?', 'The chat stays, so you can always ask the coach for a fresh one.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Throw away',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await discardDraftPlan(now);
            router.replace('/training-plan');
          }),
      },
    ]);

  // A draft opens on its first week; a running plan on this week.
  const current = isDraft ? 1 : Math.min(Math.max(planWeek(plan, now), 1), plan.weeks);
  const week = weekPick ?? current;
  const phase = phaseFor(plan, week);
  const days = weekDays(plan, sessions, week);
  const progress = planProgress(sessions, now);
  const nowWeek = planWeek(plan, now);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: isDraft ? 'Draft plan' : 'Training plan' }} />
      <Screen padTop={false} padBottom={isDraft ? FOOTER_SPACE + Spacing.xl + 56 : undefined}>
        {isDraft ? (
          <DraftHero plan={plan} now={now} />
        ) : (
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
        )}

        {!isDraft && draft ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Draft plan, ${draft.name}. Review it`}
            onPress={() => router.push({ pathname: '/training-plan', params: { draft: '1' } })}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="footnote">Draft from your coach · not started</T>
                <T style={{ fontWeight: '700' }}>{draft.name}</T>
              </View>
              <T style={{ color: c.accent, fontWeight: '600' }}>Review</T>
              <Icon name="chevron-right" size={18} color={c.accent} />
            </Card>
          </Pressable>
        ) : null}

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
              d.sessions.map((s) => <SessionRow key={s.id} session={s} draft={isDraft} />)
            )}
          </View>
        ))}
        {week !== current ? <Button title={isDraft ? 'Back to week 1' : 'Back to this week'} variant="ghost" onPress={() => setWeek(null)} style={{ alignSelf: 'center' }} /> : null}
        {isDraft ? (
          <Button title="Throw the draft away" variant="ghost" onPress={discard} disabled={busy} style={{ alignSelf: 'center' }} />
        ) : (
          <Button title="Refresh" variant="ghost" onPress={reload} style={{ alignSelf: 'center' }} />
        )}
      </Screen>
      {isDraft ? (
        <SheetFooter>
          <ErrorText message={actionError} />
          <Button title="Start this plan" size="L" onPress={start} loading={busy} />
          <Button title="Keep talking it through" variant="secondary" disabled={busy} onPress={() => router.push('/ai-coach')} />
        </SheetFooter>
      ) : null}
    </View>
  );
}

/** Top of the draft view: what it is, how long, and that nothing's on the calendar yet. */
function DraftHero({ plan, now }: { plan: TrainingPlan; now: string }) {
  const starts = plan.start_date > now ? formatDay(plan.start_date) : 'when you tap Start';
  return (
    <Card hero style={{ gap: Spacing.sm }}>
      <View style={{ alignSelf: 'flex-start' }}>
        <StatusPill label="Draft · not started" tone="plain" />
      </View>
      <T variant="headline">{plan.name}</T>
      <T variant="footnote">
        {plan.weeks} weeks · starts {starts}
        {plan.phases.length > 1 ? ` · ${plan.phases.map((p) => p.name).join(', ')}` : ''}
      </T>
      {plan.summary ? <T variant="footnote">{plan.summary}</T> : null}
      <T variant="footnote">
        Nothing’s on your calendar yet. Tap any session to see it, tell the coach what you’d change, and start the plan when
        it feels right.
      </T>
    </Card>
  );
}
