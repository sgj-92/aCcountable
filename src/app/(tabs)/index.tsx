import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import * as Haptics from 'expo-haptics';
import { Alert, AppState, Platform, RefreshControl, View } from 'react-native';

import { ChecklistCard, useDayChecklist } from '@/components/coach-checklist';
import { CoachReviews } from '@/components/day-review';
import { useWater, WaterCard } from '@/components/water-card';
import { SimpleToday } from '@/components/simple-day';
import { DayNotesCard } from '@/components/day-notes';
import { CalendarSheet } from '@/components/calendar-sheet';
import { CRing } from '@/components/c-ring';
import { Icon } from '@/components/icon';
import { DayStatusCard, OpenDayNudge } from '@/components/day-close';
import { dayLabel } from '@/components/day-field';
import { DayTypePicker } from '@/components/day-type-picker';
import { FastingBar } from '@/components/fasting-card';
import { OutlineList } from '@/components/outline-list';
import { ProgramDayCard } from '@/components/program-card';
import { FoodPlanCard } from '@/components/food-plan-card';
import { ActiveWorkoutBanner } from '@/components/training-log-card';
import { TrainingPlanCard } from '@/components/training-plan-card';
import { MacroBars, TargetLedger } from '@/components/hero';
import { MessagesCard, PeopleYouSeeCard } from '@/components/coach-card';
import { FoodSelectionContext, MealCard, MealTimeline, pickedId, type FoodSelection, type Picked } from '@/components/meal-card';
import { DayCount } from '@/components/day-count';
import { SelectionBar } from '@/components/selection-bar';
import { showMenu } from '@/components/menu';
import { PressableScale } from '@/components/pressable-scale';
import { QuickActions } from '@/components/quick-dock';
import { Skeleton } from '@/components/skeleton';
import { TabHeader } from '@/components/tab-header';
import { AddSlot, DotNote, Sparkline, Tile, TileValue } from '@/components/tiles';
import { Button, Card, Divider, ErrorText, fmt, Num, Row, Screen, Segmented, T } from '@/components/ui';
import { Overline } from '@/components/sheet';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useAutoCorrect } from '@/hooks/use-auto-correct';
import { useHealthSync } from '@/hooks/use-health-sync';
import { setWaterTarget } from '@/lib/water';
import { noteSimpleMode, setSimpleMode } from '@/lib/simple-mode';
import { setTick } from '@/lib/coach';
import { checklistForWidget, trainingLines, widgetTicks } from '@/lib/widget-logic';
import { publishTarget } from '@/lib/groups';
import { writeFoodToHealth } from '@/lib/health-sync';
import { useMealsCollapsed, useMealsLayout } from '@/hooks/use-meals-layout';
import { useWhoopEnabled } from '@/lib/whoop-pref';
import { useTheme } from '@/hooks/use-theme';
import { computeWeek, loadWeek, type WeekData, type WeekView } from '@/lib/adaptive';
import { planDay } from '@/lib/day-plan';
import { foodPlanGroups } from '@/lib/food-plan';
import { listPlanMeals, type PlanMeal } from '@/lib/plan-meals';
import { listPlanItems, logPlanItem, type PlanItem } from '@/lib/plans';
import { syncDayTypeWithTraining } from '@/lib/auto-day-type';
import { isProfileComplete, setClosedDay, setDiaryDay, type Profile, type TrainingSession } from '@/lib/api';
import { scheduleDayReminder } from '@/lib/day-reminder';
import { schedulePlanCheckIn } from '@/lib/plan-reminder';
import { applyProgram, getProgram } from '@/lib/program';
import { getActivePlan, listPlanSessions, syncPlanWithLogged } from '@/lib/training-plan';
import type { PlanSession, TrainingPlan } from '@/lib/training-plan-logic';
import type { Program } from '@/lib/program-logic';
import { addDays, formatDay, formatLongDay, isValidISODate, startOfWeek, today } from '@/lib/dates';
import { parseClock } from '@/lib/fasting';
import { buildLedgerSnapshot, snapshotKey } from '@/lib/ledger';
import { pushToLedger } from '@/lib/ledger-push';
import MacroWidget from '@/widgets/macros';
import { mealTimes } from '@/lib/meal-times';
import { defaultSlotForNow, resolveSlots, slotForMinutes, slotsForData } from '@/lib/meals';
import { nowMinutes, timeGroups } from '@/lib/time-groups';
import { listOutlines, type MealOutline } from '@/lib/outlines';
import { sumTotals } from '@/lib/nutrition';
import { sessionKcalDetail, sessionLabel, targetFor } from '@/lib/targets';

/** Clears the tab bar (and the selection bar while selecting). */
const BOTTOM_PAD = 48;
const SELECTING_PAD = 150;

export default function TodayScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ date?: string }>();
  const [date, setDay] = useState(() =>
    params.date && isValidISODate(params.date) ? params.date : today(),
  );
  // Foods (logged or planned) picked to log, retime, move or delete together (cleared on changing day).
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlyMap<string, Picked>>(new Map());
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Map());
  };
  const setDate = (d: string) => {
    setDay(d);
    stopSelecting();
  };
  // Back after midnight (the app left open overnight): if you were on "today", move on to the
  // new day, so Today and the widgets show it rather than yesterday.
  const lastToday = useRef(today());
  const rollOver = useCallback(() => {
    const t = today();
    if (lastToday.current === t) return;
    const was = lastToday.current;
    lastToday.current = t;
    setDay((d) => (d === was ? t : d));
  }, []);
  useFocusEffect(rollOver);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && rollOver());
    return () => sub.remove();
  }, [rollOver]);
  const selection: FoodSelection = {
    active: selecting,
    picked,
    toggle: (p) =>
      setPicked((m) => {
        const n = new Map(m);
        const id = pickedId(p);
        if (n.has(id)) n.delete(id);
        else n.set(id, p);
        return n;
      }),
    start: (p) => {
      if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
      setSelecting(true);
      const list = p ? (Array.isArray(p) ? p : [p]) : [];
      setPicked(new Map(list.map((x) => [pickedId(x), x])));
    },
    setMany: (ps, on) =>
      setPicked((m) => {
        const n = new Map(m);
        for (const p of ps) {
          if (on) n.set(pickedId(p), p);
          else n.delete(pickedId(p));
        }
        return n;
      }),
    stop: stopSelecting,
  };

  // The Week screen links here with ?date=...; follow it when it changes.
  const [linkedDate, setLinkedDate] = useState(params.date);
  if (params.date !== linkedDate) {
    setLinkedDate(params.date);
    if (params.date && isValidISODate(params.date)) setDay(params.date);
  }

  const { data, error, reload, refreshing, refresh } = useAsync(async () => {
    const [loaded, loadedPlan, outlines, saved, trainingPlan, loadedPlanMeals] = await Promise.all([
      loadWeek(date),
      listPlanItems(date).catch(() => [] as PlanItem[]),
      listOutlines(date).catch(() => [] as MealOutline[]),
      getProgram().catch(() => null),
      getActivePlan().catch(() => null),
      listPlanMeals(date),
    ]);
    let week = loaded;
    let plan = loadedPlan;
    let planMeals = loadedPlanMeals;
    let program: Program | null = saved;
    // Your program gives the days ahead their day types (once each); reload if it set any.
    if (program && week.dayTypes.length) {
      const changed = await applyProgram(program, week.dayTypes, today()).catch(() => false);
      program = { ...program, applied_through: addDays(today(), 6) };
      if (changed) week = await loadWeek(date);
    }
    // The day type follows the day's training (from Ledger or logged here), unless you picked it.
    const hasPlannedFoods = plan.some((i) => !i.logged_entry_id);
    if (await syncDayTypeWithTraining(date, today(), week.sessions, week.dayTypes, hasPlannedFoods).catch(() => false)) {
      [week, plan, planMeals] = await Promise.all([loadWeek(date), listPlanItems(date).catch(() => plan), listPlanMeals(date)]);
    }
    // The training plan's sessions this week (and the day before), ticked off by what you logged.
    let planSessions: PlanSession[] = [];
    if (trainingPlan) {
      const range = [addDays(week.weekStart, -1), addDays(week.weekStart, 6)] as const;
      planSessions = await listPlanSessions(trainingPlan.id, ...range).catch(() => []);
      if (await syncPlanWithLogged(planSessions, week.sessions, today()).catch(() => 0)) {
        planSessions = await listPlanSessions(trainingPlan.id, ...range).catch(() => planSessions);
      }
    }
    return { ...week, plan, planMeals, outlines, program, trainingPlan, planSessions };
  }, date);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const isToday = date === today();

  // Data from a different week is stale for this day: show the skeleton until it arrives.
  const fresh = data && data.weekStart === startOfWeek(date) ? data : undefined;
  const profile = fresh?.profile;
  const slots = resolveSlots(profile?.meal_slots);
  const windowStart = parseClock(profile?.eating_window_start);
  const windowEnd = parseClock(profile?.eating_window_end);
  const fastingWindow =
    windowStart != null && windowEnd != null ? { startMin: windowStart, endMin: windowEnd } : null;
  const defaultMeal = isToday ? defaultSlotForNow(slots, new Date(), fastingWindow) : slots[slots.length - 1].key;

  const diaryDay = !!fresh?.diaryDays.includes(date);


  const header = (
    <TabHeader
      sub={formatLongDay(date)}
      title={dayLabel(date)}
      onPrev={() => setDate(addDays(date, -1))}
      onNext={() => setDate(addDays(date, 1))}
      nextDim={isToday}
      back={isToday ? null : { label: 'Back to today', onPress: () => setDate(today()) }}
      onShare={() => router.push({ pathname: '/share-day', params: { date } })}
      onCalendar={() => setCalendarOpen(true)}
    />
  );
  const calendar = (
    <CalendarSheet visible={calendarOpen} value={date} onPick={setDate} onClose={() => setCalendarOpen(false)} />
  );

  // Only while selecting: the bar with what to do to the picked foods.
  const dock = selecting ? (
    <SelectionBar selection={selection} date={date} slots={slots} timeMode={profile?.meal_mode === 'time'} onChanged={reload} />
  ) : null;
  const quickActions = (
    <QuickActions
      onScan={() => router.push({ pathname: '/scan', params: { date, meal: defaultMeal } })}
      onAddFood={() =>
        router.push({ pathname: '/food', params: { date, meal: defaultMeal, ...(diaryDay ? { diary: '1' } : {}) } })
      }
      onLogSession={() => router.push({ pathname: '/training', params: { date } })}
      onWeighIn={() => router.push('/weigh-in')}
      onLogDay={() => router.push({ pathname: '/log-day', params: { date, ...(diaryDay ? { diary: '1' } : {}) } })}
      onBuildMeal={() => router.push({ pathname: '/build-meal', params: { date, meal: defaultMeal } })}
    />
  );

  const view = fresh && profile ? computeWeek(fresh, today()) : null;
  // The tab bar reads the phone's copy of the simple-version setting: keep it in step.
  useEffect(() => {
    if (profile) noteSimpleMode(profile.id, profile.simple_mode);
  }, [profile]);
  // The weigh-in correction steps by itself once a week when it's due.
  useAutoCorrect(fresh?.profile, view, reload);
  // Workouts and weights from Apple Health / Health Connect, when linked.
  useHealthSync(fresh?.profile, reload);
  // Tomorrow morning's reminder if today isn't finished (moved on a day once it is).
  const todayDone =
    fresh && fresh.weekStart === startOfWeek(today())
      ? fresh.closedDays.includes(today())
      : null;
  useEffect(() => {
    if (todayDone != null) scheduleDayReminder(today(), todayDone);
  }, [todayDone]);
  // The evening check-in about today's planned training still to do.
  const openToday =
    fresh && fresh.weekStart === startOfWeek(today())
      ? (fresh.trainingPlan ? fresh.planSessions : [])
          .filter((s) => s.date === today() && s.status === 'planned')
          .map((s) => s.title)
          .join('\n')
      : null;
  useEffect(() => {
    if (openToday != null) schedulePlanCheckIn(today(), openToday ? openToday.split('\n') : []);
  }, [openToday]);

  if (!fresh || !profile) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Screen padBottom={BOTTOM_PAD}>
          {header}
          {error ? (
            <>
              <ErrorText message={error} />
              <Button title="Try again" variant="secondary" onPress={reload} style={{ alignSelf: 'flex-start' }} />
            </>
          ) : (
            <TodaySkeleton />
          )}
        </Screen>
        {dock}
        {calendar}
      </View>
    );
  }

  const day = view?.days[date];
  const simple = profile.simple_mode;
  const useSimple = () => {
    setSimpleMode(profile.id, true).then(reload, () => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen
        padBottom={selecting ? SELECTING_PAD : BOTTOM_PAD}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        {header}
        <ErrorText message={error} />
        {/* What your coach said about this day. */}
        <CoachReviews key={`reviews-${date}`} date={date} />

        {simple ? (
          <SimpleToday
            userId={profile.id}
            date={date}
            isToday={isToday}
            sessions={fresh.sessions.filter((s) => s.date === date)}
            onChanged={reload}
          />
        ) : !isProfileComplete(profile) || !view || !day ? (
          <>
            <Card hero>
              <T variant="headline">Set up your profile</T>
              <T variant="footnote">Add your sex, birth date, height and weight so we can work out your daily targets.</T>
              <Button title="Go to profile" onPress={() => router.navigate('/profile')} />
            </Card>
            <Card style={{ gap: Spacing.sm }}>
              <T style={{ fontWeight: '600' }}>Just want to check in each day?</T>
              <T variant="footnote">
                The simple version skips calories and macros: each day, say how eating went and what training you did. The
                people you share with see it. You can switch to the full app any time.
              </T>
              <Button title="Use the simple version" variant="secondary" size="S" onPress={useSimple} style={{ alignSelf: 'flex-start' }} />
            </Card>
          </>
        ) : (
          <FoodSelectionContext value={selection}>
            <TodayBody
              key={date}
              data={fresh}
              view={view}
              date={date}
              isToday={isToday}
              slots={slots}
              fastingWindow={fastingWindow}
              onChanged={reload}
              onOpenDate={setDate}
              quickActions={quickActions}
            />
          </FoodSelectionContext>
        )}
      </Screen>
      {dock}
      {calendar}
    </View>
  );
}

function TodayBody({
  data,
  view,
  date,
  isToday,
  slots,
  fastingWindow,
  onChanged,
  onOpenDate,
  quickActions,
}: {
  data: WeekData & {
    plan: PlanItem[];
    planMeals: PlanMeal[];
    outlines: MealOutline[];
    program: Program | null;
    trainingPlan: TrainingPlan | null;
    planSessions: PlanSession[];
  };
  /** Go to another day on Today (from the reminder about an open day). */
  onOpenDate: (date: string) => void;
  view: WeekView;
  date: string;
  isToday: boolean;
  slots: ReturnType<typeof resolveSlots>;
  fastingWindow: { startMin: number; endMin: number } | null;
  onChanged: () => void;
  /** Scan meal, Add food, +: beside the Meals heading. */
  quickActions: ReactNode;
}) {
  const c = useTheme();
  const { profile } = data;
  const day = view.days[date];
  const sessions = data.sessions.filter((s) => s.date === date);
  const food = data.food.filter((f) => f.date === date);
  const eaten = sumTotals(food);
  const target = day.adjusted;
  const [diaryOverride, setDiaryOverride] = useState<boolean | null>(null);
  const [closedOverride, setClosedOverride] = useState<boolean | null>(null);
  const [mealsLayout, setMealsLayout] = useMealsLayout();
  // Collapsed: each meal is one line naming its foods; tap one to open it. Selecting opens them all.
  const [collapsedPref, setCollapsedPref] = useMealsCollapsed();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggleCollapsed = () => {
    setCollapsedPref(!collapsedPref);
    setOpened(new Set());
  };
  const [breakdown, setBreakdown] = useState(false);
  const selection = useContext(FoodSelectionContext);
  const collapse = (key: string) =>
    collapsedPref && !selection?.active && !opened.has(key)
      ? { collapsed: true, onExpand: () => setOpened((o) => new Set(o).add(key)) }
      : {};
  const diary = diaryOverride ?? view.diary.has(date);
  const note = data.notes?.[date];
  const closed = closedOverride ?? view.closed.has(date);
  const closedUnder = !diary && date < today() && food.length > 0 && eaten.kcal < target;

  async function toggleDiary(on: boolean) {
    setDiaryOverride(on);
    try {
      await setDiaryDay(date, on);
      onChanged();
    } catch (e) {
      setDiaryOverride(null);
      Alert.alert('Couldn’t change that', e instanceof Error ? e.message : String(e));
    }
  }

  async function toggleClosed(on: boolean) {
    setClosedOverride(on);
    try {
      await setClosedDay(date, on);
      if (on && Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // The first close asks to allow reminders, for days you forget.
      if (date === today()) scheduleDayReminder(date, on, on);
      onChanged();
    } catch (e) {
      setClosedOverride(null);
      Alert.alert('Couldn’t change that', e instanceof Error ? e.message : String(e));
    }
  }

  // Earlier days you haven't finished (for the reminder card).
  const loggedKcal = new Map<string, number>();
  for (const f of data.food) loggedKcal.set(f.date, (loggedKcal.get(f.date) ?? 0) + (f.kcal ?? 0));
  const firstLogged = data.food.reduce<string | null>((m, f) => (m == null || f.date < m ? f.date : m), null);
  const closeEarlier = async (d: string) => {
    try {
      await setClosedDay(d, true);
      onChanged();
    } catch (e) {
      Alert.alert('Couldn’t close that day', e instanceof Error ? e.message : String(e));
    }
  };
  // Diary only from the reminder: mark it, then open the day to fill it in (close it from there).
  const diaryEarlier = async (d: string) => {
    try {
      await setDiaryDay(d, true);
      onOpenDate(d);
    } catch (e) {
      Alert.alert('Couldn’t change that day', e instanceof Error ? e.message : String(e));
    }
  };
  // Skipping from the reminder, but keeping a rough record: Diary only, then write the day out.
  const noteEarlier = async (d: string) => {
    try {
      await setDiaryDay(d, true);
      router.push({ pathname: '/log-day', params: { date: d, diary: '1' } });
    } catch (e) {
      Alert.alert('Couldn’t change that day', e instanceof Error ? e.message : String(e));
    }
  };
  const trainingLabel =
    sessions.length === 1 ? sessionLabel(sessions[0]).toLowerCase() : sessions.length > 1 ? 'training' : 'rest day';
  // How the day's training fuel was shaped (see lib/fuel): recovery in, a carb ceiling, shared fuel.
  const f = day.fuel;
  const fuelNote = day.raw.dayType
    ? null
    : [
        f.recovery > 0 ? `+${fmt(f.recovery)} kcal recovery fuel from yesterday's training` : null,
        f.toTomorrow < 0 ? `${fmt(-f.toTomorrow)} kcal of today's fuel saved for tomorrow's recovery` : null,
        f.overCeiling < 0
          ? `${fmt(-f.overCeiling)} kcal over today's carb ceiling (${f.ceilingGPerKg.toFixed(1)} g/kg) shared over the rest of the week`
          : null,
        f.shared > 0 ? `+${fmt(f.shared)} kcal shared from earlier training this week` : null,
      ]
        .filter(Boolean)
        .join(' · ') || null;

  // The plan for the day: what's still to eat, sized so the day lands on target.
  const dayPlan = planDay(data.plan, food, { kcal: target, protein_g: day.proteinG, carbs_g: day.carbsG, fat_g: day.fatG });
  const plannedFor = (meal: string) =>
    data.plan.filter((i) => i.meal === meal && !dayPlan.isLogged(i)).map((item) => ({ item, grams: dayPlan.gramsFor(item) }));

  // Meal times around training, once a session today has a start time.
  const shownSlots = slotsForData(slots, [...food.map((f) => f.meal), ...data.plan.map((i) => i.meal)]);
  const timedTraining = sessions
    .filter((s) => s.start_time && parseClock(s.start_time) != null)
    .map((s) => ({ startMin: parseClock(s.start_time)!, durationMin: s.actual_duration_min ?? s.duration_min }));
  const times = timedTraining.length ? mealTimes(shownSlots, timedTraining, fastingWindow) : null;

  // The food plan: planned meals still to eat, each logged with one tap. Shown above Meals, so
  // the meals below hold just what's been eaten.
  const openPlan = data.plan.filter((i) => !dayPlan.isLogged(i));
  const planGroups = foodPlanGroups(
    openPlan.map((item) => ({ item, grams: dayPlan.gramsFor(item) })),
    data.planMeals,
    slots,
    times,
  );
  const showPlan = planGroups.length > 0;

  // Your coaches' expectations and checklists, ticked off for the day (and sent to Ledger).
  const checklist = useDayChecklist(profile.id, date);
  // Water for the day (also on the Today widget).
  const water = useWater(date);
  const [waterTarget, setWaterTargetState] = useState(profile.water_target_ml);

  // Two-way sync with Ledger: send the day whenever it changes (skipped if not set up).
  const ledgerSnapshot = buildLedgerSnapshot({
    date,
    sessions,
    slots: shownSlots,
    food,
    plan: data.plan,
    planMeals: data.planMeals,
    isLogged: dayPlan.isLogged,
    gramsFor: dayPlan.gramsFor,
    times,
    target: { kcal: target, proteinG: day.proteinG, carbsG: day.carbsG, fatG: day.fatG },
    dayType: day.raw.dayType ?? null,
    diaryOnly: diary,
    weightKg: data.weighIns.find((w) => w.date === date)?.weight_kg ?? null,
    // Training calories go to carbs, so a rest day's carbs are the day's less the training's.
    restCarbsG: day.carbsG - (targetFor(profile, date, sessions, view.rates)?.training ?? 0) / 4,
    checklist: checklist.items,
  });
  const ledgerKey = snapshotKey(ledgerSnapshot);
  useEffect(() => {
    const t = setTimeout(() => pushToLedger(JSON.parse(ledgerKey)).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [ledgerKey]);

  // Home-screen widget: ticks made on it (iPhone) are saved when it's next updated, which also
  // happens each time the app comes back to the front.
  const [widgetRefresh, setWidgetRefresh] = useState(0);
  const reloadChecklist = checklist.reload;
  const comeBack = useCallback(() => setWidgetRefresh((n) => n + 1), []);
  useEffect(() => {
    MacroWidget.onTicks = (ops) => {
      Promise.all(widgetTicks(ops).map((t) => setTick(profile.id, t.coachId, t.itemId, t.period, t.done).catch(() => {}))).then(reloadChecklist);
    };
    const sub = AppState.addEventListener('change', (s) => s === 'active' && comeBack());
    return () => sub.remove();
  }, [profile.id, reloadChecklist, comeBack]);
  useFocusEffect(comeBack);

  // Home-screen widget: today's eaten against the targets, whenever either changes.
  const widgetKey = isToday
    ? JSON.stringify({
        refresh: widgetRefresh,
        checklist: checklistForWidget(checklist.items),
        training: trainingLines(sessions, data.planSessions, date).join('\n'),
        waterMl: water.ml ?? 0,
        waterTarget,
        planName: data.trainingPlan?.name ?? '',
        planStart: data.trainingPlan?.start_date ?? '',
        planWeeks: data.trainingPlan?.weeks ?? 0,
        date,
        kcal: Math.round(eaten.kcal),
        kcalTarget: Math.round(target),
        protein: Math.round(eaten.proteinG),
        proteinTarget: Math.round(day.proteinG),
        fat: Math.round(eaten.fatG),
        fatTarget: Math.round(day.fatG),
        carbs: Math.round(eaten.carbsG),
        carbsTarget: Math.round(day.carbsG),
      })
    : null;
  useEffect(() => {
    if (!widgetKey) return;
    try {
      const { refresh: _r, ...props } = JSON.parse(widgetKey);
      MacroWidget.show(props);
    } catch {
      // A build without the widget (or Expo Go): nothing to update.
    }
  }, [widgetKey]);

  // Apple Health / Health Connect: the day's food, rewritten a moment after it changes (when linked).
  const healthKey = JSON.stringify({
    date,
    kcal: Math.round(eaten.kcal),
    proteinG: Math.round(eaten.proteinG),
    carbsG: Math.round(eaten.carbsG),
    fatG: Math.round(eaten.fatG),
  });
  useEffect(() => {
    const t = setTimeout(() => writeFoodToHealth(JSON.parse(healthKey)), 2000);
    return () => clearTimeout(t);
  }, [healthKey]);

  // The day's target as worked out here, for your groups (they see the number you see).
  const targetProtein = day.proteinG;
  useEffect(() => {
    if (date <= today()) publishTarget(date, target, targetProtein).catch(() => {});
  }, [date, target, targetProtein]);

  async function logPlanned(item: PlanItem, grams: number, eatenAt?: number | null) {
    try {
      await logPlanItem(item, grams, eatenAt);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onChanged();
    } catch (e) {
      Alert.alert('Couldn’t log that', e instanceof Error ? e.message : String(e));
    }
  }

  const tiles = (
    <Row gap={Spacing.md} style={{ alignItems: 'stretch' }}>
      <TrainingTile profile={profile} sessions={sessions} date={date} isToday={isToday} view={view} />
      <WeightTile view={view} date={date} isToday={isToday} />
    </Row>
  );
  const statusCard = (
    <DayStatusCard
      date={date}
      closed={closed}
      diary={diary}
      eaten={eaten.kcal}
      target={target}
      logged={food.length > 0}
      onClosed={toggleClosed}
      onDiary={toggleDiary}
    />
  );

  return (
    <>
      {isToday ? <MessagesCard show="unread" /> : null}
      {isToday ? <ActiveWorkoutBanner /> : null}
      {isToday ? (
        <OpenDayNudge
          closed={view.closed}
          diary={view.diary}
          loggedKcal={loggedKcal}
          firstLogged={firstLogged}
          onOpen={onOpenDate}
          onClose={closeEarlier}
          onDiaryOnly={diaryEarlier}
          onWriteNote={noteEarlier}
        />
      ) : null}
      {/* The day's count, quietly; tap for how the target is made up. */}
      <DayCount
        kcal={{ value: eaten.kcal, target }}
        protein={{ value: eaten.proteinG, target: day.proteinG }}
        fat={{ value: eaten.fatG, target: day.fatG }}
        carbs={{ value: eaten.carbsG, target: day.carbsG }}
        expanded={breakdown}
        onPress={() => setBreakdown((b) => !b)}
      />
      {diary || closed ? (
        <T variant="footnote" style={{ paddingHorizontal: 4, marginTop: -Spacing.sm }}>
          {[closed ? 'Day closed' : null, diary ? 'Diary only · not counted' : null].filter(Boolean).join(' · ')}
        </T>
      ) : null}
      <ChecklistCard lists={checklist.active} items={checklist.items} onToggle={checklist.toggle} isToday={isToday} canAdd />
      <WaterCard
        ml={water.ml}
        target={waterTarget}
        onAdd={water.add}
        onGoal={(ml) => {
          setWaterTargetState(ml);
          setWaterTarget(profile.id, ml).catch(() => setWaterTargetState(profile.water_target_ml));
        }}
      />
      {breakdown ? (
        <Card hero style={{ alignItems: 'center', gap: Spacing.md, paddingBottom: 14 }}>
          <CRing
            eaten={eaten.kcal}
            target={target}
            training={day.raw.training}
            closedUnder={closedUnder}
            note={diary ? 'Diary only · not counted' : undefined}
          />
          <TargetLedger
            baseLabel={day.raw.dayType ?? 'base'}
            dayType={!!day.raw.dayType}
            base={day.raw.base}
            training={day.raw.training}
            trainingLabel={trainingLabel}
            weekBalance={day.adjustment}
            target={target}
          />
          <View style={{ alignSelf: 'stretch' }}>
            <Divider />
          </View>
          <MacroBars
            macros={[
              { label: 'Protein', value: eaten.proteinG, target: day.proteinG, color: c.protein },
              { label: 'Carbs', value: eaten.carbsG, target: day.carbsG, color: c.carbs },
              { label: 'Fat', value: eaten.fatG, target: day.fatG, color: c.fat },
            ]}
          />
          {fuelNote ? (
            <T variant="footnote" style={{ alignSelf: 'stretch' }}>
              {fuelNote}
            </T>
          ) : null}
        </Card>
      ) : null}
      {isToday && fastingWindow ? (
        // Day type and eating window side by side (the day type takes the row while it's being picked).
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md }}>
          <DayTypePicker half date={date} dayTypes={data.dayTypes} selectedIds={data.assignments[date] ?? []} onChanged={onChanged} />
          <FastingBar {...fastingWindow} food={data.food} />
        </View>
      ) : (
        <DayTypePicker date={date} dayTypes={data.dayTypes} selectedIds={data.assignments[date] ?? []} onChanged={onChanged} />
      )}
      {data.program ? (
        <ProgramDayCard
          program={data.program}
          date={date}
          dayTypes={data.dayTypes}
          assignedIds={data.assignments[date] ?? []}
          sessions={sessions}
          trainingDelta={day.raw.dayType ? day.raw.training : 0}
          balance={day.adjustment}
          eaten={eaten.kcal}
          target={target}
          logged={food.length > 0}
          finished={date < today() || closed}
          isToday={isToday}
          diaryOnly={diary}
          onChanged={onChanged}
        />
      ) : null}
      {data.trainingPlan ? <TrainingPlanCard plan={data.trainingPlan} sessions={data.planSessions} date={date} onChanged={onChanged} /> : null}
      {showPlan && !selection?.active ? <FoodPlanCard date={date} groups={planGroups} onLog={logPlanned} onChanged={onChanged} /> : null}

      <Row style={{ justifyContent: 'space-between', alignItems: 'center', paddingTop: Spacing.md, paddingHorizontal: 4 }}>
        <Row gap={Spacing.md} style={{ alignItems: 'center', flexShrink: 1 }}>
          <T variant="title" style={{ fontSize: 20, lineHeight: 25 }}>
            Meals
          </T>
          {(food.length || data.plan.length) && selection ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={selection.active ? 'Stop selecting' : 'Select foods to log, time, move or delete together'}
              hitSlop={8}
              onPress={() => (selection.active ? selection.stop() : selection.start())}>
              <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                {selection.active ? 'Done' : 'Select'}
              </T>
            </PressableScale>
          ) : null}
          {(food.length || data.plan.length) && !selection?.active ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={collapsedPref ? 'Show every food' : 'Collapse meals to one line each'}
              hitSlop={8}
              onPress={toggleCollapsed}>
              <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                {collapsedPref ? 'Expand' : 'Collapse'}
              </T>
            </PressableScale>
          ) : null}
        </Row>
        {selection?.active ? null : quickActions}
      </Row>
      {selection?.active ? (
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          Tick foods to act on them together, or hold a food’s ≡ and drag it into place.
        </T>
      ) : profile.meal_mode === 'time' ? null : (
        <View style={{ width: 150, alignSelf: 'flex-end' }}>
          <Segmented
            height={32}
            value={mealsLayout}
            onChange={setMealsLayout}
            options={[
              { label: 'Timeline', value: 'timeline' },
              { label: 'Cards', value: 'cards' },
            ]}
          />
        </View>
      )}
      {selection?.active ? null : note ? (
        // The day as you wrote it (diary only); tap to change it.
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`The day as you wrote it: ${note}`}
          accessibilityHint="Opens it to edit"
          onPress={() => router.push({ pathname: '/log-day', params: { date, diary: '1' } })}
          style={({ pressed }) => ({
            gap: Spacing.sm,
            padding: Spacing.lg,
            borderRadius: 20,
            backgroundColor: pressed ? c.pressed : c.surface,
          })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Overline>As you wrote it</Overline>
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
              Edit
            </T>
          </Row>
          <T color={c.text}>{note}</T>
        </PressableScale>
      ) : food.length > 0 || date > today() ? null : (
        // Nothing logged yet: type the day out in your own words (the + menu has it after that).
        <PressableScale
          accessibilityRole="button"
          accessibilityHint="Opens a box to type what you ate"
          onPress={() => router.push({ pathname: '/log-day', params: { date, ...(diary ? { diary: '1' } : {}) } })}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
            padding: Spacing.lg,
            borderRadius: 20,
            backgroundColor: pressed ? c.pressed : c.surface,
          })}>
          <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: c.accentBg, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="list" size={19} color={c.accentText} strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T style={{ fontWeight: '700' }}>Write out your day</T>
            <T variant="footnote">
              {diary
                ? 'Type what you ate, however you like. It’s kept as written.'
                : 'Type what you ate, however you like, and AI works out the calories.'}
            </T>
          </View>
          <Icon name="chevron-right" size={16} color={c.text3} strokeWidth={2.2} />
        </PressableScale>
      )}
      {selection?.active ? null : (
        // Meals listed on the Plan tab that nothing's been logged into yet.
        <OutlineList outlines={data.outlines} food={food} date={date} title="Still to eat" pendingOnly onChanged={onChanged} />
      )}
      {profile.meal_mode === 'time' ? (
        <MealTimeline>
          {timeGroups(food, showPlan && !selection?.active ? [] : openPlan, times, isToday).map((g) => (
            <MealCard
              key={g.key}
              variant="timeline"
              timeGroup={{ minutes: g.minutes }}
              label=""
              meal={slotForMinutes(slots, g.minutes ?? nowMinutes(), fastingWindow)}
              date={date}
              items={g.items}
              planned={g.planned.map((item) => ({ item, grams: dayPlan.gramsFor(item) }))}
              time={g.suggested}
              onLogPlanned={logPlanned}
              slots={slots}
              diary={diary}
              onChanged={onChanged}
              {...collapse(g.key)}
            />
          ))}
        </MealTimeline>
      ) : (() => {
        const cards = shownSlots.map(({ key, label }) => (
          <MealCard
            key={key}
            variant={mealsLayout === 'timeline' ? 'timeline' : 'card'}
            label={label}
            meal={key}
            date={date}
            items={food.filter((f) => f.meal === key)}
            planned={showPlan && !selection?.active ? [] : plannedFor(key)}
            time={times?.[key]}
            onLogPlanned={logPlanned}
            slots={slots}
            diary={diary}
            onChanged={onChanged}
            {...collapse(key)}
          />
        ));
        return mealsLayout === 'timeline' ? <MealTimeline>{cards}</MealTimeline> : cards;
      })()}

      <View style={{ height: Spacing.sm }} />
      {tiles}
      <DayNotesCard key={`notes-${date}`} userId={profile.id} date={date} />
      {statusCard}
      {isToday ? <MessagesCard show="read" /> : null}
      {isToday ? <PeopleYouSeeCard /> : null}
    </>
  );
}

function TrainingTile({
  profile,
  sessions,
  date,
  isToday,
  view,
}: {
  profile: Profile;
  sessions: TrainingSession[];
  date: string;
  isToday: boolean;
  view: WeekView;
}) {
  const c = useTheme();
  const whoop = useWhoopEnabled();
  const add = () => router.push({ pathname: '/training', params: { date } });
  const open = (s: TrainingSession) => router.push({ pathname: '/training', params: { id: s.id, date } });

  if (sessions.length === 0) {
    const title = isToday ? 'Rest day' : date > today() ? 'Nothing planned' : 'No session logged';
    return (
      <Tile overline="Training" overlineColor={c.training} onPress={add} accessibilityLabel={`${title}. Add a session`}>
        <T style={{ fontSize: 16, lineHeight: 21, fontWeight: '600' }}>{title}</T>
        <T variant="footnote">{isToday ? 'Nothing planned today' : formatDay(date)}</T>
        <AddSlot label="+ Session" />
      </Tile>
    );
  }

  const details = sessions.map((s) => ({ s, burn: sessionKcalDetail(profile, s, view.rates) }));
  const net = details.reduce((sum, d) => sum + (d.burn?.net ?? 0), 0);
  // Sessions marked as didn't happen stay on the day, adding nothing.
  const missed = sessions.filter((s) => s.missed);
  const allMissed = missed.length === sessions.length;
  const allConfirmed = details.every((d) => d.burn?.source === 'actual' || d.burn?.source === 'missed');
  const first = sessions[0];
  const title =
    sessions.length === 1
      ? `${sessionLabel(first)} · ${first.actual_duration_min ?? first.duration_min}′`
      : `${sessions.length} sessions`;
  const canConfirm = date <= today();
  const fromHistory = details.some((d) => d.burn?.source === 'history');
  const note = allMissed
    ? { label: sessions.length === 1 ? 'Didn’t happen' : 'None of them happened', color: c.warn }
    : missed.length
      ? { label: `${missed.length} didn’t happen`, color: c.warn }
      : allConfirmed
        ? { label: whoop ? '✓ WHOOP confirmed' : '✓ Confirmed', color: c.good }
        : canConfirm
          ? { label: 'Estimate · tap to confirm', color: c.info }
          : { label: fromHistory ? `Estimate from your ${whoop ? 'WHOOP' : 'workout'} history` : 'Estimate', color: c.text3 };

  const onPress =
    sessions.length === 1
      ? () => open(first)
      : () =>
          showMenu(
            [...sessions.map((s) => ({ label: `${sessionLabel(s)}${s.missed ? ' (didn’t happen)' : ''}`, onPress: () => open(s) })), { label: 'Add a session', onPress: add }],
            'Training',
          );

  return (
    <Tile
      overline="Training"
      overlineColor={c.training}
      onPress={onPress}
      accessibilityLabel={`${title}, ${allConfirmed ? '' : 'about '}${fmt(net)} kcal. ${note.label}`}>
      <T
        style={{ fontSize: 16, lineHeight: 21, fontWeight: '600', textDecorationLine: allMissed ? 'line-through' : 'none' }}
        color={allMissed ? c.text2 : undefined}
        numberOfLines={1}>
        {title}
      </T>
      <Num size="m" color={allMissed ? c.text3 : c.training} style={{ fontSize: 24, lineHeight: 28 }}>
        {allConfirmed ? '' : '≈ '}+{fmt(net)}
      </Num>
      <DotNote label={note.label} color={note.color} />
    </Tile>
  );
}

function WeightTile({ view, date, isToday }: { view: WeekView; date: string; isToday: boolean }) {
  const c = useTheme();
  const trend = view.trend.filter((p) => p.date <= date);
  const latest = trend.at(-1);
  const loggedThatDay = latest?.date === date;
  const paceColor =
    view.pace === 'on-track' ? c.good : view.pace === 'wrong-direction' ? c.alert : view.pace === 'not-enough-data' ? c.text2 : c.warn;

  let note: { label: string; color: string };
  if (loggedThatDay) note = { label: isToday ? 'Logged ✓ today' : 'Logged ✓ that morning', color: c.good };
  else if (isToday && view.rate != null)
    note = { label: `${view.rate < 0 ? '−' : '+'}${Math.abs(view.rate).toFixed(2)} kg/wk`, color: paceColor };
  else if (isToday) note = { label: 'Not logged today', color: c.info };
  else note = { label: 'Not logged that day', color: c.text2 };

  return (
    <Tile
      overline="Weight"
      onPress={() => router.push('/weigh-in')}
      accessibilityLabel={latest ? `Weight, ${latest.weight.toFixed(1)} kg. ${note.label}. Log weight` : 'Weight. Log your first weigh-in'}>
      {latest ? (
        <>
          {/* The latest weigh-in, as you'd read it on the scale; the line below is the trend. */}
          <TileValue value={latest.weight.toFixed(1)} unit="kg" />
          <T variant="footnote" color={note.color} style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
            {note.label}
          </T>
          <Sparkline values={trend.slice(-14).map((p) => p.trend)} />
        </>
      ) : (
        <>
          <T style={{ fontSize: 16, lineHeight: 21, fontWeight: '600' }}>No weigh-ins yet</T>
          <T variant="footnote">See whether the plan is working</T>
          <AddSlot label="+ Weigh in" />
        </>
      )}
    </Tile>
  );
}

function TodaySkeleton() {
  return (
    <>
      <Row gap={Spacing.md} style={{ paddingHorizontal: 4, paddingVertical: 4 }}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={26} radius={6} style={{ flex: 1 }} width={undefined} />
        ))}
      </Row>
      <Skeleton height={44} radius={22} />
      <Card hero style={{ gap: 14 }}>
        <Skeleton width={96} height={14} radius={7} />
        <Row gap={Spacing.md}>
          <Skeleton width={32} height={32} radius={16} />
          <Skeleton height={14} radius={7} style={{ flex: 1 }} width={undefined} />
        </Row>
        <Row gap={Spacing.md}>
          <Skeleton width={32} height={32} radius={16} />
          <Skeleton width="60%" height={14} radius={7} />
        </Row>
      </Card>
    </>
  );
}

