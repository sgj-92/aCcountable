import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { SessionRow } from '@/components/plan-session-row';
import { Button, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDay, today } from '@/lib/dates';
import { completePlanSession, updatePlanSession } from '@/lib/training-plan';
import { phaseFor, planWeek, type PlanSession, type TrainingPlan } from '@/lib/training-plan-logic';

/**
 * Today's sessions from your training plan, and (on today) yesterday's if it never got logged, with
 * quick ways to say how it went, or to have the coach rework the day or the week around it (it
 * suggests the changes; you apply them in the chat).
 */
export function TrainingPlanCard({
  plan,
  sessions,
  date,
  onChanged,
}: {
  plan: TrainingPlan;
  sessions: PlanSession[];
  date: string;
  onChanged: () => void;
}) {
  const c = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const week = planWeek(plan, date);
  if (week < 1 || week > plan.weeks) return null;
  const todays = sessions.filter((s) => s.date === date).sort((a, b) => a.position - b.position);
  const yesterday = date === today() ? sessions.filter((s) => s.date === addDays(date, -1) && s.status === 'planned') : [];
  const phase = phaseFor(plan, week);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try {
      await fn();
      onChanged();
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: Spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Opens Training on the Plan tab"
        onPress={() => router.navigate({ pathname: '/plan', params: { view: 'training', at: String(Date.now()) } })}>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: 4 }}>
          <T variant="footnote" style={{ fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' }}>
            Training plan · week {week}
            {phase ? ` · ${phase.name}` : ''}
          </T>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
            Plan ›
          </T>
        </Row>
      </Pressable>
      {yesterday.map((s) => (
        <View key={s.id} style={{ gap: Spacing.sm, padding: Spacing.lg, borderRadius: 18, backgroundColor: c.infoBg }}>
          <T color={c.text}>
            Yesterday’s <T style={{ fontWeight: '700' }}>{s.title}</T> isn’t logged. How did it go?
          </T>
          <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
            <Button title="Did it" size="S" loading={busy === s.id} onPress={() => run(s.id, () => completePlanSession(s))} />
            <Button title="Didn’t happen" size="S" variant="secondary" disabled={!!busy} onPress={() => run(s.id, () => updatePlanSession(s.id, { status: 'skipped' }))} />
            <Button
              title="Rework my week"
              size="S"
              variant="secondary"
              disabled={!!busy}
              onPress={() =>
                router.push({
                  pathname: '/ai-coach',
                  params: { send: `I missed yesterday’s ${s.title} (${formatDay(s.date)}). Can you rework the next few days around it?` },
                })
              }
            />
          </Row>
        </View>
      ))}
      {todays.length ? (
        <>
          {todays.map((s) => (
            <SessionRow key={s.id} session={s} />
          ))}
          {date === today() && todays.some((s) => s.status === 'planned') ? (
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Asks your coach for another option for today"
              hitSlop={8}
              onPress={() => {
                const open = todays.filter((s) => s.status === 'planned').map((s) => s.title);
                router.push({
                  pathname: '/ai-coach',
                  params: { send: `I can’t do today’s ${open.join(' and ')} as planned. What should I do instead?` },
                });
              }}
              style={({ pressed }) => ({ alignSelf: 'flex-end', paddingHorizontal: 4, opacity: pressed ? 0.6 : 1 })}>
              <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
                Can’t do it today? Ask the coach ›
              </T>
            </Pressable>
          ) : null}
        </>
      ) : (
        <View style={{ padding: Spacing.lg, borderRadius: 18, backgroundColor: c.surface }}>
          <T variant="footnote">Rest day in your plan. Recovery is part of it.</T>
        </View>
      )}
    </View>
  );
}
