import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { CRing } from '@/components/c-ring';
import { MacroBars, TargetLedger, WeekStrip } from '@/components/hero';
import { MealCard, MealTimeline } from '@/components/meal-card';
import { Overline } from '@/components/sheet';
import { TabHeader } from '@/components/tab-header';
import { Card, Divider, ErrorText, fmt, Loading, Num, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { computeWeek } from '@/lib/adaptive';
import { loadClientWeek } from '@/lib/coach';
import { addDays, formatDay, formatLongDay, today } from '@/lib/dates';
import { planDay } from '@/lib/day-plan';
import { formatClock } from '@/lib/fasting';
import { resolveSlots, slotsForData } from '@/lib/meals';
import { sumTotals } from '@/lib/nutrition';
import { sessionKcalDetail, sessionLabel } from '@/lib/targets';
import { weekSummary } from '@/lib/week-summary';

/**
 * A client's diary, as their coach sees it: the day's target and what they ate, their meals,
 * training and weight, and the week. Read-only; the numbers are worked out exactly as on the
 * client's own Today.
 */
export default function ClientScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const [date, setDate] = useState(today());
  const { data, error, refreshing, refresh } = useAsync(() => loadClientWeek(params.id, date), `client:${params.id}:${date}`);
  const name = params.name || 'Client';
  const isToday = date === today();

  const header = (
    <TabHeader
      sub={`${name} · ${formatLongDay(date)}`}
      title={isToday ? 'Today' : formatDay(date)}
      onPrev={() => setDate(addDays(date, -1))}
      onNext={() => setDate(addDays(date, 1))}
      nextDim={isToday}
      back={isToday ? null : { label: 'Back to today', onPress: () => setDate(today()) }}
    />
  );

  if (!data) {
    return (
      <Screen padTop={false}>
        <Stack.Screen options={{ title: name }} />
        {header}
        {error ? <ErrorText message={error} /> : <Loading />}
      </Screen>
    );
  }

  const view = computeWeek(data.week, today());
  const day = view?.days[date];
  const profile = data.week.profile;
  if (!view || !day) {
    return (
      <Screen padTop={false}>
        <Stack.Screen options={{ title: name }} />
        {header}
        <Card>
          <T variant="footnote">{name} hasn’t finished setting up their profile yet, so there are no targets to show.</T>
        </Card>
      </Screen>
    );
  }

  const sessions = data.week.sessions.filter((s) => s.date === date);
  const food = data.week.food.filter((f) => f.date === date);
  const eaten = sumTotals(food);
  const target = day.adjusted;
  const diary = view.diary.has(date);
  const slots = resolveSlots(profile.meal_slots);
  const dayPlan = planDay(data.plan, food, { kcal: target, protein_g: day.proteinG, carbs_g: day.carbsG, fat_g: day.fatG });
  const shownSlots = slotsForData(slots, [...food.map((f) => f.meal), ...data.plan.map((i) => i.meal)]);
  const trainingLabel =
    sessions.length === 1 ? sessionLabel(sessions[0]).toLowerCase() : sessions.length > 1 ? 'training' : 'rest day';
  const latest = view.trend.at(-1);

  return (
    <Screen padTop={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <Stack.Screen options={{ title: name }} />
      {header}

      <Card hero style={{ alignItems: 'center', gap: Spacing.md, paddingBottom: 14 }}>
        <CRing
          eaten={eaten.kcal}
          target={target}
          training={day.raw.training}
          closedUnder={!diary && date < today() && food.length > 0 && eaten.kcal < target}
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
      </Card>

      <Row gap={Spacing.md} style={{ alignItems: 'stretch' }}>
        <Card style={{ flex: 1, gap: 6 }}>
          <Overline color={c.training}>Training</Overline>
          {sessions.length === 0 ? (
            <T variant="footnote">Rest day</T>
          ) : (
            sessions.map((s) => {
              const burn = sessionKcalDetail(profile, s, view.rates);
              return (
                <View key={s.id} style={{ gap: 1 }}>
                  <T style={{ fontWeight: '600' }} numberOfLines={1}>
                    {sessionLabel(s)} · {s.actual_duration_min ?? s.duration_min}′
                  </T>
                  <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                    {s.start_time ? `${formatClock(Number(s.start_time.slice(0, 2)) * 60 + Number(s.start_time.slice(3, 5)))} · ` : ''}
                    {burn ? `${s.actual_kcal != null ? '' : '≈ '}${fmt(burn.net)} kcal` : ''}
                    {s.actual_kcal != null ? ' · confirmed' : ''}
                  </T>
                </View>
              );
            })
          )}
        </Card>
        <Card style={{ flex: 1, gap: 6 }}>
          <Overline>Weight</Overline>
          {latest ? (
            <>
              <Num size="m" style={{ fontSize: 24, lineHeight: 28 }}>
                {latest.trend.toFixed(1)}
                <T variant="footnote"> kg trend</T>
              </Num>
              <T variant="footnote">
                {view.rate != null ? `${view.rate > 0 ? '+' : '−'}${Math.abs(view.rate).toFixed(2)} kg/week` : 'Not enough weigh-ins yet'}
                {` · goal ${profile.goal === 'lose' ? '−' : profile.goal === 'gain' ? '+' : ''}${profile.goal === 'maintain' ? 'maintain' : `${profile.goal_rate_kg_per_week} kg/week`}`}
              </T>
            </>
          ) : (
            <T variant="footnote">No weigh-ins yet</T>
          )}
        </Card>
      </Row>

      <Row style={{ justifyContent: 'space-between', alignItems: 'baseline', paddingTop: Spacing.md, paddingHorizontal: 4 }}>
        <T variant="title" style={{ fontSize: 20, lineHeight: 25 }}>
          Meals
        </T>
        <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
          {fmt(eaten.kcal)} kcal eaten{diary ? ' · diary only' : ''}
        </T>
      </Row>
      {food.length === 0 && data.plan.length === 0 ? (
        <Card>
          <T variant="footnote">Nothing logged{isToday ? ' yet today' : ' this day'}.</T>
        </Card>
      ) : (
        <MealTimeline>
          {shownSlots.map(({ key, label }) => (
            <MealCard
              key={key}
              readOnly
              variant="timeline"
              label={label}
              meal={key}
              date={date}
              items={food.filter((f) => f.meal === key)}
              planned={data.plan
                .filter((i) => i.meal === key && !dayPlan.isLogged(i))
                .map((item) => ({ item, grams: dayPlan.gramsFor(item) }))}
              slots={slots}
              onChanged={refresh}
            />
          ))}
        </MealTimeline>
      )}

      <Card hero style={{ gap: Spacing.md }}>
        <Overline>The week</Overline>
        <WeekStrip days={view.week.days} viewedDate={date} summary={weekSummary(view.week)} interactive={false} />
      </Card>
    </Screen>
  );
}
