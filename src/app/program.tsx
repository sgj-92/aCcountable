import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, Switch, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Icon } from '@/components/icon';
import { programDayType, trainingLine } from '@/components/program-card';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Field, fmt, Loading, Row, Screen, Stepper, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { computeWeek, loadWeek } from '@/lib/adaptive';
import { addDays, formatDay, formatWeekRange, startOfWeek, today, weekDates } from '@/lib/dates';
import { combineDayTypes, listDayTypes, restKcalOf, type DayType } from '@/lib/day-types';
import { deleteProgram, getProgram, saveProgram } from '@/lib/program';
import {
  blankProgram,
  MAX_PROGRAM_WEEKS,
  programAdjustments,
  programDayFor,
  resizeProgram,
  WEEKDAYS,
  type Program,
} from '@/lib/program-logic';
import { motion } from '@/lib/motion';

/**
 * Your program: the weeks you should be following, a day type (or several) for each day.
 * Shows a week at a time, each day's eating and training next to what actually happened
 * and what changed the target; Edit to set it up.
 */
export default function ProgramScreen() {
  const { data, error, reload } = useAsync(async () => {
    const [program, dayTypes] = await Promise.all([getProgram(), listDayTypes()]);
    return { program, dayTypes };
  }, 'program');
  const [editing, setEditing] = useState(false);

  if (!data) return <Screen>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  const { program, dayTypes } = data;

  if (dayTypes.length === 0) {
    return (
      <Screen>
        <Card hero style={{ gap: Spacing.sm }}>
          <T variant="headline">Set up your day types first</T>
          <T variant="footnote">
            A program is a run of day types: “Strength day” on Monday, “Padel day” on Tuesday, and so on. Save the days you agreed with
            your coach, with their targets, training and meals, then come back to lay out the weeks.
          </T>
          <Button title="Set up day types" onPress={() => router.replace('/day-types')} />
        </Card>
      </Screen>
    );
  }

  if (editing || !program) {
    return (
      <ProgramEditor
        initial={program}
        dayTypes={dayTypes}
        onDone={async () => {
          setEditing(false);
          await reload();
        }}
        onCancel={program ? () => setEditing(false) : undefined}
      />
    );
  }
  return <ProgramWeeks program={program} dayTypes={dayTypes} onEdit={() => setEditing(true)} />;
}

// ───────────── a week of the program, against what happened ─────────────

function ProgramWeeks({ program, dayTypes, onEdit }: { program: Program; dayTypes: DayType[]; onEdit: () => void }) {
  const c = useTheme();
  const [weekStart, setWeekStart] = useState(() => {
    const t = startOfWeek(today());
    return t < program.start_date ? program.start_date : t;
  });
  const { data } = useAsync(() => loadWeek(weekStart), `program-week-${weekStart}`);
  const view = data && data.weekStart === weekStart ? computeWeek(data, today()) : null;
  const first = programDayFor(program, weekStart);
  const restKcal = restKcalOf(dayTypes);
  const ended = !first && weekStart >= program.start_date;

  return (
    <Screen>
      <Card hero style={{ gap: 4 }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <T variant="headline" style={{ flex: 1, fontSize: 22, lineHeight: 28 }} numberOfLines={1}>
            {program.name}
          </T>
          <Button title="Edit" variant="secondary" size="S" onPress={onEdit} />
        </Row>
        <T variant="footnote">
          {program.weeks} week{program.weeks === 1 ? '' : 's'} from {formatDay(program.start_date)}
          {program.repeats ? ', repeating' : ''}. Upcoming days get the program’s day type a week ahead; change any day on Today.
        </T>
        {program.notes ? (
          <T variant="footnote" color={c.text}>
            {program.notes}
          </T>
        ) : null}
      </Card>

      <Stepper
        label={first ? `Week ${first.week}${program.weeks > 1 ? ` of ${program.weeks}` : ''} · ${formatWeekRange(weekStart)}` : formatWeekRange(weekStart)}
        onPrev={() => setWeekStart(addDays(weekStart, -7))}
        onNext={() => setWeekStart(addDays(weekStart, 7))}
      />

      {weekStart < program.start_date ? (
        <T variant="footnote" style={{ textAlign: 'center' }}>
          Before the program starts.
        </T>
      ) : ended ? (
        <T variant="footnote" style={{ textAlign: 'center' }}>
          After the program ends.
        </T>
      ) : null}

      <Card style={{ gap: 0, paddingVertical: 4 }}>
        {weekDates(weekStart).map((date, i) => {
          const planned = programDayType(program, date, dayTypes);
          const day = view?.days[date];
          const ids = data?.assignments[date] ?? [];
          const chosen = ids.map((id) => dayTypes.find((d) => d.id === id)).filter((d): d is DayType => !!d);
          const assigned = combineDayTypes(chosen, restKcal);
          const sessions = data?.sessions.filter((s) => s.date === date) ?? [];
          const food = data?.food.filter((f) => f.date === date) ?? [];
          const closed = !!view?.closed.has(date);
          const finished = date < today() || closed;
          const items =
            day && (planned || assigned)
              ? programAdjustments({
                  planned,
                  assigned,
                  sessions,
                  trainingDelta: day.raw.dayType ? day.raw.training : 0,
                  balance: day.adjustment,
                  eaten: day.eaten,
                  target: day.adjusted,
                  logged: food.length > 0,
                  finished,
                  isToday: date === today(),
                  diaryOnly: !!view?.diary.has(date),
                })
              : [];
          return (
            <Pressable
              key={date}
              accessibilityRole="button"
              accessibilityHint="Opens this day on Today"
              onPress={() => {
                router.back();
                router.navigate({ pathname: '/', params: { date } });
              }}
              style={({ pressed }) => ({
                paddingVertical: 12,
                gap: 3,
                borderTopWidth: i ? 1 : 0,
                borderTopColor: c.line,
                opacity: pressed ? 0.7 : 1,
              })}>
              <Row gap={Spacing.sm} style={{ alignItems: 'baseline' }}>
                <T style={{ fontWeight: '700', width: 44 }} color={date === today() ? c.accentText : c.text}>
                  {WEEKDAYS[i]}
                </T>
                <T style={{ fontWeight: '600', flex: 1 }} numberOfLines={1}>
                  {planned?.name ?? (programDayFor(program, date) ? 'Nothing set' : '—')}
                </T>
                {planned ? <T style={{ fontVariant: ['tabular-nums'], fontWeight: '600' }}>{fmt(planned.kcal)}</T> : null}
                {closed ? <Icon name="check" size={14} color={c.good} strokeWidth={2.6} /> : null}
              </Row>
              {planned ? (
                <View style={{ paddingLeft: 44 + Spacing.sm, gap: 1 }}>
                  <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                    P {fmt(planned.protein_g)} · C {fmt(planned.carbs_g)} · F {fmt(planned.fat_g)} · {trainingLine(planned)}
                  </T>
                  {items.map((a, k) => (
                    <T
                      key={k}
                      variant="footnote"
                      color={a.kind === 'switched' || a.kind === 'off-program' ? c.warn : a.kind === 'result' ? c.text : c.text2}>
                      {a.kind === 'result' ? '' : '• '}
                      {a.text}
                    </T>
                  ))}
                  {day && !finished && Math.round(day.adjusted) !== planned.kcal && !view?.diary.has(date) ? (
                    <T variant="footnote" color={c.text} style={{ fontWeight: '600' }}>
                      Target {fmt(day.adjusted)} kcal
                    </T>
                  ) : null}
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </Card>
      <T variant="footnote" style={{ paddingHorizontal: 4 }}>
        Tap a day to open it on Today.
      </T>
    </Screen>
  );
}

// ───────────── setting it up ─────────────

function ProgramEditor({
  initial,
  dayTypes,
  onDone,
  onCancel,
}: {
  initial: Program | null;
  dayTypes: DayType[];
  onDone: () => void;
  onCancel?: () => void;
}) {
  const c = useTheme();
  const [p, setP] = useState<Program>(() => initial ?? blankProgram(today()));
  const [open, setOpen] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thisWeek = startOfWeek(today());
  const set = (patch: Partial<Program>) => setP((old) => ({ ...old, ...patch }));
  const anySet = p.days.some((d) => d.length > 0);

  /** Tapping a day type for a day: a rest day stands alone; training days add up ("HIIT + Padel"). */
  function toggle(index: number, dt: DayType) {
    const now = (p.days[index] ?? []).map((id) => dayTypes.find((d) => d.id === id)).filter((d): d is DayType => !!d);
    let next: DayType[];
    if (dt.sessions.length === 0) next = now.length === 1 && now[0].id === dt.id ? [] : [dt];
    else {
      const training = now.filter((d) => d.sessions.length > 0);
      next = training.some((d) => d.id === dt.id) ? training.filter((d) => d.id !== dt.id) : [...training, dt];
    }
    const days = p.days.map((d, i) => (i === index ? next.map((x) => x.id) : d));
    set({ days });
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
  }

  const copyFirstWeek = () => set({ days: p.days.map((_, i) => [...(p.days[i % 7] ?? [])]) });

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await saveProgram(p, initial, dayTypes, today());
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    Alert.alert('Delete the program?', 'Days it already set keep their day types; you can change them on Today.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteProgram();
            router.back();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padBottom={FOOTER_SPACE + Spacing.lg}>
        {!initial ? (
          <Card hero style={{ gap: 4 }}>
            <T variant="headline">Put in your program</T>
            <T variant="footnote">
              Lay out the weeks you should be following, a day type for each day. Upcoming days then get their day type
              (targets, meals and training) by themselves, and Today shows the program’s day next to anything that changed it.
            </T>
          </Card>
        ) : null}

        <Card style={{ gap: Spacing.md }}>
          <Field label="Name" value={p.name} onChangeText={(v) => set({ name: v })} maxLength={60} />
          <View style={{ gap: 6 }}>
            <T variant="footnote">Starts (Monday)</T>
            <Stepper
              label={`${formatDay(p.start_date)}${p.start_date === thisWeek ? ' · this week' : p.start_date === addDays(thisWeek, 7) ? ' · next week' : ''}`}
              onPrev={() => set({ start_date: addDays(p.start_date, -7) })}
              onNext={() => set({ start_date: addDays(p.start_date, 7) })}
            />
          </View>
          <View style={{ gap: 6 }}>
            <T variant="footnote">Length</T>
            <Stepper
              label={`${p.weeks} week${p.weeks === 1 ? '' : 's'}`}
              onPrev={() => setP((old) => resizeProgram(old, old.weeks - 1))}
              onNext={() => setP((old) => resizeProgram(old, old.weeks + 1))}
              nextDisabled={p.weeks >= MAX_PROGRAM_WEEKS}
            />
          </View>
          <Row style={{ justifyContent: 'space-between', minHeight: 44 }}>
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '600' }}>Repeat when it ends</T>
              <T variant="footnote">{p.repeats ? 'Starts again from week 1.' : 'Stops after the last week.'}</T>
            </View>
            <Switch
              value={p.repeats}
              onValueChange={(v) => set({ repeats: v })}
              trackColor={{ true: c.switchOn, false: c.track }}
              thumbColor="#FFFFFF"
              accessibilityLabel="Repeat when it ends"
            />
          </Row>
          <Field
            label="Notes · optional"
            value={p.notes ?? ''}
            onChangeText={(v) => set({ notes: v || null })}
            multiline
            maxLength={2000}
            placeholder="e.g. Deload in week 4, cardio after lifting"
          />
        </Card>

        {Array.from({ length: p.weeks }, (_, w) => (
          <View key={w} style={{ gap: Spacing.sm }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <Overline>{`Week ${w + 1} · ${formatWeekRange(addDays(p.start_date, w * 7))}`}</Overline>
              {w === 0 && p.weeks > 1 ? (
                <Pressable accessibilityRole="button" onPress={copyFirstWeek} hitSlop={8}>
                  <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                    Copy to every week
                  </T>
                </Pressable>
              ) : null}
            </Row>
            <Card style={{ gap: 0, paddingVertical: 4 }}>
              {WEEKDAYS.map((wd, d) => {
                const index = w * 7 + d;
                const ids = p.days[index] ?? [];
                const chosen = ids.map((id) => dayTypes.find((x) => x.id === id)).filter((x): x is DayType => !!x);
                const combined = combineDayTypes(chosen, restKcalOf(dayTypes));
                const isOpen = open === index;
                return (
                  <View key={d} style={{ borderTopWidth: d ? 1 : 0, borderTopColor: c.line }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isOpen }}
                      accessibilityLabel={`Week ${w + 1} ${wd}: ${combined?.name ?? 'nothing set'}`}
                      onPress={() => setOpen(isOpen ? null : index)}
                      style={({ pressed }) => ({ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, opacity: pressed ? 0.7 : 1 })}>
                      <T style={{ fontWeight: '700', width: 44 }}>{wd}</T>
                      <View style={{ flex: 1 }}>
                        <T style={{ fontWeight: '600' }} color={combined ? c.text : c.text3} numberOfLines={1}>
                          {combined?.name ?? 'Nothing set'}
                        </T>
                        {combined ? (
                          <T variant="footnote" numberOfLines={1}>
                            {fmt(combined.kcal)} kcal · {trainingLine(combined)}
                          </T>
                        ) : null}
                      </View>
                      <Icon name="chevron-right" size={14} color={c.text3} strokeWidth={2.2} />
                    </Pressable>
                    {isOpen ? (
                      <Animated.View entering={motion(FadeIn.duration(160))} style={{ paddingBottom: Spacing.md, gap: Spacing.sm }}>
                        <Row style={{ flexWrap: 'wrap' }}>
                          {dayTypes.map((dt) => (
                            <Chip key={dt.id} label={dt.name} active={ids.includes(dt.id)} onPress={() => toggle(index, dt)} />
                          ))}
                          {ids.length ? <Chip label="Clear" active={false} onPress={() => set({ days: p.days.map((x, i) => (i === index ? [] : x)) })} /> : null}
                        </Row>
                        <T variant="footnote">A rest day stands alone; tap more than one training day to combine them.</T>
                      </Animated.View>
                    ) : null}
                  </View>
                );
              })}
            </Card>
          </View>
        ))}

        {initial ? <Button title="Delete program" variant="ghost" onPress={remove} style={{ alignSelf: 'center' }} /> : null}
        <ErrorText message={error} />
      </Screen>
      <SheetFooter>
        <Row gap={Spacing.sm}>
          {onCancel ? <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ flex: 1 }} /> : null}
          <Button title={initial ? 'Save program' : 'Start program'} onPress={save} loading={saving} disabled={!anySet} style={{ flex: 2 }} />
        </Row>
      </SheetFooter>
    </View>
  );
}
