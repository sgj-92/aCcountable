import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Button, Card, fmt, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { TrainingSession } from '@/lib/api';
import { today } from '@/lib/dates';
import { assignDayTypes, combineDayTypes, restKcalOf, type DayType } from '@/lib/day-types';
import { programAdjustments, programDayFor, WEEKDAYS, type Adjustment, type Program } from '@/lib/program-logic';
import { activityName } from '@/lib/whoop';

/** The program's day types for a date, combined, or undefined. */
export function programDayType(p: Program | null, date: string, dayTypes: DayType[]): DayType | undefined {
  const pd = p ? programDayFor(p, date) : null;
  if (!pd) return undefined;
  const chosen = pd.ids.map((id) => dayTypes.find((d) => d.id === id)).filter((d): d is DayType => !!d);
  return combineDayTypes(chosen, restKcalOf(dayTypes));
}

/** "Strength 60 min · Padel 90 min", or "Rest" for a day without training. */
export function trainingLine(dt: Pick<DayType, 'sessions'>): string {
  return dt.sessions.length
    ? dt.sessions.map((s) => `${activityName(s.whoop_activity, s.activity)} ${s.duration_min} min`).join(' · ')
    : 'Rest';
}

/**
 * Today: what the program says for the day (eating and training) and what's changed it:
 * a different day type, training added or missed, the week balance, and how the day went.
 */
export function ProgramDayCard({
  program,
  date,
  dayTypes,
  assignedIds,
  sessions,
  trainingDelta,
  balance,
  eaten,
  target,
  logged,
  finished,
  isToday,
  diaryOnly,
  onChanged,
}: {
  program: Program;
  date: string;
  dayTypes: DayType[];
  assignedIds: string[];
  sessions: TrainingSession[];
  trainingDelta: number;
  balance: number;
  eaten: number;
  target: number;
  logged: boolean;
  finished: boolean;
  isToday: boolean;
  diaryOnly: boolean;
  onChanged: () => void;
}) {
  const c = useTheme();
  const [busy, setBusy] = useState(false);
  const pd = programDayFor(program, date);
  if (!pd) return null;
  const planned = programDayType(program, date, dayTypes);
  const chosen = assignedIds.map((id) => dayTypes.find((d) => d.id === id)).filter((d): d is DayType => !!d);
  const assigned = combineDayTypes(chosen, restKcalOf(dayTypes));
  const items = programAdjustments({
    planned,
    assigned,
    sessions,
    trainingDelta,
    balance,
    eaten,
    target,
    logged,
    finished,
    isToday,
    diaryOnly,
  });

  async function useProgram() {
    const ids = pd?.ids ?? [];
    setBusy(true);
    try {
      await assignDayTypes(date, ids.map((id) => dayTypes.find((d) => d.id === id)).filter((d): d is DayType => !!d), dayTypes);
      onChanged();
    } catch (e) {
      Alert.alert('Couldn’t change the day', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const where = `Week ${pd.week}${program.weeks > 1 ? ` of ${program.weeks}` : ''} · ${WEEKDAYS[pd.weekday]}`;
  const offPlan = items.some((i) => i.kind === 'switched' || i.kind === 'off-program');

  return (
    <Card style={{ gap: Spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Opens your program"
        onPress={() => router.push('/program')}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, gap: 4 })}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <Overline>{`${program.name} · ${where}`}</Overline>
          <Icon name="chevron-right" size={14} color={c.text3} strokeWidth={2.2} />
        </Row>
        {planned ? (
          <>
            <Row style={{ justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 }}>
              <T variant="headline" style={{ flex: 1 }} numberOfLines={1}>
                {planned.name}
              </T>
              <T style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{fmt(planned.kcal)} kcal</T>
            </Row>
            <View style={{ paddingHorizontal: 4, gap: 2 }}>
              <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                Eat · P {fmt(planned.protein_g)} g · C {fmt(planned.carbs_g)} g · F {fmt(planned.fat_g)} g
                {planned.meals.length ? ` · ${planned.meals.length} foods planned` : ''}
              </T>
              <T variant="footnote">Train · {trainingLine(planned)}</T>
            </View>
          </>
        ) : (
          <T variant="footnote" style={{ paddingHorizontal: 4 }}>
            Nothing set in the program for this day.
          </T>
        )}
      </Pressable>

      {items.length ? (
        <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.line, paddingTop: Spacing.sm, paddingHorizontal: 4 }}>
          <T variant="caption" color={c.text2} style={{ fontWeight: '700', letterSpacing: 0.6 }}>
            {finished ? 'HOW IT WENT' : 'ADJUSTMENTS'}
          </T>
          {items.map((a, i) => (
            <AdjustmentRow key={i} a={a} />
          ))}
          {planned && Math.round(target) !== planned.kcal && !diaryOnly ? (
            <T variant="footnote" color={c.text} style={{ fontWeight: '600' }}>
              Target {finished ? 'was' : 'now'} {fmt(target)} kcal
            </T>
          ) : null}
        </View>
      ) : planned ? (
        <Row gap={6} style={{ alignItems: 'center', paddingHorizontal: 4 }}>
          <Icon name="check" size={14} color={c.good} strokeWidth={2.6} />
          <T variant="footnote" color={c.good} style={{ fontWeight: '600' }}>
            On program, no adjustments
          </T>
        </Row>
      ) : null}

      {/* Following the program again is for today and the days ahead; past days keep what happened. */}
      {offPlan && pd.ids.length && date >= today() ? (
        <Button title={`Follow the program (${planned?.name ?? 'its day'})`} variant="secondary" size="S" loading={busy} onPress={useProgram} />
      ) : null}
    </Card>
  );
}

function AdjustmentRow({ a }: { a: Adjustment }) {
  const c = useTheme();
  const color =
    a.kind === 'result' ? c.text : a.kind === 'todo' ? c.info : a.kind === 'switched' || a.kind === 'off-program' ? c.warn : c.text;
  return (
    <Row gap={8} style={{ alignItems: 'flex-start' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color, marginTop: 7 }} />
      <T variant="footnote" color={a.kind === 'result' ? c.text : undefined} style={{ flex: 1 }}>
        {a.text}
      </T>
    </Row>
  );
}
