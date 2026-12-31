import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';

import { DemoButton } from '@/components/demo-button';
import { Icon } from '@/components/icon';
import { stateTone } from '@/components/plan-session-row';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { StatusPill } from '@/components/tiles';
import { Button, Card, ErrorText, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, formatLongDay, today } from '@/lib/dates';
import { ACTIVITY_LABELS } from '@/lib/nutrition';
import { completePlanSession, getPlanSession, updatePlanSession } from '@/lib/training-plan';
import { sessionState, STATE_LABEL } from '@/lib/training-plan-logic';
import { workoutForPlanSession, workoutsFor } from '@/lib/workouts';

/** One session of your training plan: what to do, tick off the exercises, and how it went. */
export default function PlanSessionScreen() {
  const c = useTheme();
  // `draft`: a session in the draft you're still talking through (nothing to tick or log yet).
  const { id, draft: draftParam } = useLocalSearchParams<{ id: string; draft?: string }>();
  const draft = draftParam === '1';
  const { data: s, error: loadError, reload } = useAsync(() => getPlanSession(id), `plan-session:${id}`);
  // The workout logged for it in the training log, if there is one.
  const { data: workouts } = useAsync(() => workoutsFor('plan_session_id', [id]), `plan-session-workout:${id}`);
  const workout = workouts?.[0];
  const [ticked, setTicked] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!s) return <Screen padTop={false}>{loadError ? <ErrorText message={loadError} /> : <Loading />}</Screen>;

  const done = ticked ?? s.done_exercises;
  const state = sessionState(s, today());
  const open = s.status === 'planned';
  const due = s.date <= today();
  const ask = (prefill: string) => router.push({ pathname: '/ai-coach', params: { prefill } });
  const actionable = open && due && !draft;
  const canLog = actionable && s.exercises.length > 0;

  const startWorkout = () =>
    act(async () => {
      const wid = await workoutForPlanSession(s, today());
      router.push({ pathname: '/workout', params: { id: wid } });
    });

  async function tick(i: number) {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i].sort((a, b) => a - b);
    setTicked(next);
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    try {
      await updatePlanSession(s!.id, { done_exercises: next });
    } catch (e) {
      setTicked(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function act(fn: () => Promise<unknown>, then?: () => void) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      reload();
      then?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const skip = () =>
    act(
      () => updatePlanSession(s.id, { status: 'skipped' }),
      () =>
        Alert.alert('Tell your coach?', 'It can rearrange the coming days around it.', [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Tell coach',
            onPress: () =>
              router.push({ pathname: '/ai-coach', params: { send: `${s.title} on ${formatDay(s.date)} didn’t happen. Can you rework the next few days around it?` } }),
          },
        ]),
    );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: formatDay(s.date) }} />
      <Screen padTop={false} padBottom={draft ? undefined : FOOTER_SPACE + Spacing.xl + (actionable ? 56 : 0) + (canLog ? 52 : 0)}>
        <Card hero style={{ gap: Spacing.sm }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }} gap={Spacing.sm}>
            <T variant="headline" style={{ flex: 1 }}>
              {s.title}
            </T>
            <StatusPill label={draft ? 'Draft' : STATE_LABEL[state]} tone={draft ? 'plain' : stateTone(state)} />
          </Row>
          <T variant="footnote">
            {formatLongDay(s.date)} · {ACTIVITY_LABELS[s.activity]} · {s.duration_min} min · {s.intensity}
          </T>
          {s.focus ? <T color={c.text}>{s.focus}</T> : null}
          {s.note ? <T variant="footnote">Note: {s.note}</T> : null}
        </Card>

        {s.exercises.length ? (
          <>
            <Overline>{draft ? 'Exercises' : `Exercises · ${done.length} of ${s.exercises.length} done`}</Overline>
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              {s.exercises.map((e, i) => {
                const on = done.includes(i);
                return (
                  <Pressable
                    key={i}
                    accessibilityRole={draft ? undefined : 'checkbox'}
                    accessibilityState={draft ? undefined : { checked: on }}
                    disabled={draft}
                    accessibilityLabel={`${e.name}${e.detail ? `, ${e.detail}` : ''}`}
                    onPress={() => tick(i)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
                    {draft ? null : (
                      <View
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 13,
                          borderWidth: 2,
                          borderColor: on ? c.good : c.line,
                          backgroundColor: on ? c.good : 'transparent',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}>
                        {on ? <Icon name="check" size={15} color={c.onAccent} strokeWidth={3} /> : null}
                      </View>
                    )}
                    <View style={{ flex: 1, gap: 2 }}>
                      <T style={{ fontWeight: '600', textDecorationLine: on ? 'line-through' : 'none' }}>{e.name}</T>
                      {e.detail ? <T variant="footnote">{e.detail}</T> : null}
                      {e.notes ? <T variant="footnote">{e.notes}</T> : null}
                    </View>
                    <DemoButton name={e.name} />
                  </Pressable>
                );
              })}
            </Card>
          </>
        ) : null}

        <ErrorText message={error} />
        {open || draft ? null : (
          <Button
            title={s.status === 'done' ? 'Mark as not done' : 'Put it back in the plan'}
            variant="ghost"
            onPress={() => act(() => updatePlanSession(s.id, { status: 'planned', session_id: null }))}
            style={{ alignSelf: 'center' }}
          />
        )}
        {workout && workout.status === 'done' ? (
          <Button title="See the workout you logged" variant="secondary" onPress={() => router.push({ pathname: '/workout', params: { id: workout.id } })} />
        ) : null}
        {s.status === 'done' && s.session_id ? (
          <T variant="footnote" style={{ textAlign: 'center' }}>
            Logged as training, so today’s targets count it.
          </T>
        ) : null}
        {draft ? (
          <Button
            title="Ask the coach to change this session"
            variant="ghost"
            onPress={() => ask(`In the draft, about ${s.title} on ${formatDay(s.date)}: `)}
            style={{ alignSelf: 'center' }}
          />
        ) : open && s.date === today() ? (
          <Button
            title="Can’t do it today? Ask the coach"
            variant="ghost"
            onPress={() => router.push({ pathname: '/ai-coach', params: { send: `I can’t do today’s ${s.title} as planned. What should I do instead?` } })}
            style={{ alignSelf: 'center' }}
          />
        ) : (
          <Button title="Ask the coach about this session" variant="ghost" onPress={() => ask(`About ${s.title} on ${formatDay(s.date)}: `)} style={{ alignSelf: 'center' }} />
        )}
      </Screen>
      {actionable ? (
        <SheetFooter>
          {canLog ? (
            <Button
              title={workout?.status === 'active' ? 'Carry on with the workout' : 'Start workout · log each set'}
              size="L"
              onPress={startWorkout}
              loading={busy}
            />
          ) : null}
          <Button
            title={canLog ? 'Just mark it done' : 'Done · log it'}
            size={canLog ? 'M' : 'L'}
            variant={canLog ? 'secondary' : 'primary'}
            onPress={() => act(() => completePlanSession(s))}
            loading={busy && !canLog}
            disabled={busy}
          />
          <Row gap={Spacing.sm}>
            <Button title="Didn’t happen" variant="secondary" onPress={skip} disabled={busy} style={{ flex: 1 }} />
            <Button
              title="Did something else"
              variant="secondary"
              disabled={busy}
              onPress={() => ask(`Instead of ${s.title} on ${formatDay(s.date)}, I did `)}
              style={{ flex: 1 }}
            />
          </Row>
        </SheetFooter>
      ) : null}
    </View>
  );
}
