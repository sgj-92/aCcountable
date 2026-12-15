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
 * quick ways to say how it went.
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
      <Pressable accessibilityRole="button" accessibilityHint="Opens your training plan" onPress={() => router.push('/training-plan')}>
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
            <Button title="Skipped" size="S" variant="secondary" disabled={!!busy} onPress={() => run(s.id, () => updatePlanSession(s.id, { status: 'skipped' }))} />
            <Button
              title="Tell coach"
              size="S"
              variant="secondary"
              onPress={() => router.push({ pathname: '/ai-coach', params: { prefill: `About yesterday’s ${s.title} (${formatDay(s.date)}): ` } })}
            />
          </Row>
        </View>
      ))}
      {todays.length ? (
        todays.map((s) => <SessionRow key={s.id} session={s} />)
      ) : (
        <View style={{ padding: Spacing.lg, borderRadius: 18, backgroundColor: c.surface }}>
          <T variant="footnote">Rest day in your plan. Recovery is part of it.</T>
        </View>
      )}
    </View>
  );
}
