import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, RefreshControl, Text, View } from "react-native";

import { CheckinReminderRow } from "@/components/checkin-reminder-row";
import { CheckinView } from "@/components/checkin-view";
import { Icon } from "@/components/icon";
import { CRing } from "@/components/c-ring";
import { ChecklistEditor } from "@/components/coach-checklist";
import { ReviewDayCard } from "@/components/day-review";
import { MacroBars, TargetLedger, WeekStrip } from "@/components/hero";
import { MealCard, MealTimeline } from "@/components/meal-card";
import { Overline } from "@/components/sheet";
import { TabHeader } from "@/components/tab-header";
import {
  Button,
  Card,
  Divider,
  ErrorText,
  fmt,
  Loading,
  Num,
  Row,
  Screen,
  T,
} from "@/components/ui";
import { Spacing } from "@/constants/theme";
import { useAsync } from "@/hooks/use-async";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { computeWeek } from "@/lib/adaptive";
import { loadClientWeek } from "@/lib/coach";
import { loadMemberWeek } from "@/lib/groups";
import { addDays, formatDay, formatLongDay, today } from "@/lib/dates";
import { planDay } from "@/lib/day-plan";
import { formatClock } from "@/lib/fasting";
import { resolveSlots, slotsForData } from "@/lib/meals";
import { unreadForMe, type MessageContext } from "@/lib/messages";
import { sumTotals } from "@/lib/nutrition";
import { sessionKcalDetail, sessionLabel } from "@/lib/targets";
import { weekSummary } from "@/lib/week-summary";
import { useNicknames } from "@/lib/nicknames";

/**
 * A client's diary, as their coach sees it: the day's target and what they ate, their meals,
 * training and weight, and the week. Read-only; the numbers are worked out exactly as on the
 * client's own Today.
 */
export default function ClientScreen() {
  const c = useTheme();
  // With `group`: a group member's day (read-only, no messages).
  const params = useLocalSearchParams<{
    id: string;
    name?: string;
    date?: string;
    group?: string;
    /** Opened from their Journey: the Journey button goes back to it. */
    from?: string;
  }>();
  const group = params.group ?? null;
  const [date, setDate] = useState(
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
      ? params.date
      : today(),
  );
  const { data, error, refreshing, refresh } = useAsync(
    () =>
      group
        ? loadMemberWeek(group, params.id, date)
        : loadClientWeek(params.id, date),
    `client:${group ?? ""}:${params.id}:${date}`,
  );
  const nick = useNicknames();
  const name = nick(params.id) || params.name || (group ? "Member" : "Client");
  // A coach can open the client's Journey (a group member's day has no Journey).
  const screenOptions = {
    title: name,
    headerRight: group
      ? undefined
      : () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${name}'s Journey`}
            hitSlop={8}
            onPress={() =>
              params.from === "journey" && router.canGoBack()
                ? router.back()
                : router.push({ pathname: "/client-journey", params: { id: params.id, name } })
            }
            style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 6 }}
          >
            <Icon name="route" size={18} color={c.accentText} />
            <Text style={{ color: c.accentText, fontSize: 16, fontWeight: "600" }}>Journey</Text>
          </Pressable>
        ),
  };
  const isToday = date === today();
  const { session } = useAuth();
  const me = session?.user.id ?? "";
  // Replies from the client you haven't read, refreshed whenever this screen is shown.
  const [unread, setUnread] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!me || group) return;
      unreadForMe(me)
        .then((m) => setUnread(m.get(params.id)?.count ?? 0))
        .catch(() => {});
    }, [me, params.id, group]),
  );
  /** Opens the conversation, with what you tapped attached. */
  const messageAbout = (context: MessageContext | null) =>
    router.push({
      pathname: "/messages",
      params: {
        other: params.id,
        name,
        ...(context ? { ctx: JSON.stringify(context), about: params.id } : {}),
      },
    });

  const header = (
    <TabHeader
      sub={`${name} · ${formatLongDay(date)}`}
      title={isToday ? "Today" : formatDay(date)}
      onPrev={() => setDate(addDays(date, -1))}
      onNext={() => setDate(addDays(date, 1))}
      nextDim={isToday}
      back={
        isToday
          ? null
          : { label: "Back to today", onPress: () => setDate(today()) }
      }
    />
  );

  if (!data) {
    return (
      <Screen padTop={false}>
        <Stack.Screen options={screenOptions} />
        {header}
        {error ? <ErrorText message={error} /> : <Loading />}
      </Screen>
    );
  }

  const view = computeWeek(data.week, today());
  const day = view?.days[date];
  const profile = data.week.profile;
  // Someone on the simple version (or without targets yet): their check-in and training.
  if (profile.simple_mode || !view || !day) {
    const daySessions = data.week.sessions.filter((s) => s.date === date);
    const hidden = !!data.visibleFrom && date < data.visibleFrom;
    return (
      <Screen padTop={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        <Stack.Screen options={screenOptions} />
        {header}
        {hidden ? (
          <Card>
            <T variant="footnote">
              {name} shares from {formatDay(data.visibleFrom!)}, so nothing before then is shown.
            </T>
          </Card>
        ) : (
          <CheckinView checkin={data.checkins[date]} sessions={daySessions} name={name} isToday={isToday} full />
        )}
        {group ? null : (
          <>
            <Button
              title={unread ? `Message ${name} · ${unread} new repl${unread === 1 ? "y" : "ies"}` : `Message ${name} about this day`}
              variant="secondary"
              icon="💬"
              onPress={() => messageAbout({ type: "day", date, label: formatDay(date) })}
            />
            {hidden ? null : <ReviewDayCard key={`${params.id}:${date}`} clientId={params.id} clientName={name} date={date} />}
            <ChecklistEditor key={`checklist:${params.id}:${date}`} clientId={params.id} clientName={name} date={date} />
            <CheckinReminderRow clientId={params.id} name={name} />
          </>
        )}
        {profile.simple_mode ? null : (
          <T variant="footnote" style={{ paddingHorizontal: 4 }}>
            {name} hasn’t finished setting up their profile yet, so there are no targets to show.
          </T>
        )}
      </Screen>
    );
  }

  const sessions = data.week.sessions.filter((s) => s.date === date);
  const food = data.week.food.filter((f) => f.date === date);
  const eaten = sumTotals(food);
  const target = day.adjusted;
  const diary = view.diary.has(date);
  const note = data.week.notes?.[date];
  const slots = resolveSlots(profile.meal_slots);
  const dayPlan = planDay(data.plan, food, {
    kcal: target,
    protein_g: day.proteinG,
    carbs_g: day.carbsG,
    fat_g: day.fatG,
  });
  const shownSlots = slotsForData(slots, [
    ...food.map((f) => f.meal),
    ...data.plan.map((i) => i.meal),
  ]);
  const trainingLabel =
    sessions.length === 1
      ? sessionLabel(sessions[0]).toLowerCase()
      : sessions.length > 1
        ? "training"
        : "rest day";
  const latest = view.trend.at(-1);

  return (
    <Screen
      padTop={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} />
      }
    >
      <Stack.Screen options={screenOptions} />
      {header}
      {data.visibleFrom && date < data.visibleFrom ? (
        <Card>
          <T variant="footnote">
            {name} shares their diary from {formatDay(data.visibleFrom)}, so
            nothing before then is shown.
          </T>
        </Card>
      ) : null}

      <Card
        hero
        style={{ alignItems: "center", gap: Spacing.md, paddingBottom: 14 }}
      >
        <CRing
          eaten={eaten.kcal}
          target={target}
          training={day.raw.training}
          closedUnder={
            !diary && date < today() && food.length > 0 && eaten.kcal < target
          }
          note={diary ? "Diary only · not counted" : undefined}
        />
        <TargetLedger
          baseLabel={day.raw.dayType ?? "base"}
          dayType={!!day.raw.dayType}
          base={day.raw.base}
          training={day.raw.training}
          trainingLabel={trainingLabel}
          weekBalance={day.adjustment}
          target={target}
        />
        <View style={{ alignSelf: "stretch" }}>
          <Divider />
        </View>
        <MacroBars
          macros={[
            {
              label: "Protein",
              value: eaten.proteinG,
              target: day.proteinG,
              color: c.protein,
            },
            {
              label: "Carbs",
              value: eaten.carbsG,
              target: day.carbsG,
              color: c.carbs,
            },
            { label: "Fat", value: eaten.fatG, target: day.fatG, color: c.fat },
          ]}
        />
      </Card>

      {/* A check-in, if they wrote one (anyone can, on the simple version). */}
      {data.visibleFrom && date < data.visibleFrom ? null : (
        <CheckinView checkin={data.checkins[date]} sessions={sessions} name={name} isToday={isToday} />
      )}

      {group ? null : (
        <>
          <Button
            title={
              unread
                ? `Message ${name} · ${unread} new repl${unread === 1 ? "y" : "ies"}`
                : `Message ${name} about this day`
            }
            variant="secondary"
            icon="💬"
            onPress={() =>
              messageAbout({ type: "day", date, label: formatDay(date) })
            }
          />
          <T variant="footnote" style={{ paddingHorizontal: 4, marginTop: -6 }}>
            Tap a meal, food, session or the weight to message about it.
          </T>
          {/* Check in on the day: a verdict and comment they're notified of. */}
          {data.visibleFrom && date < data.visibleFrom ? null : (
            <ReviewDayCard key={`${params.id}:${date}`} clientId={params.id} clientName={name} date={date} />
          )}
          <ChecklistEditor key={`checklist:${params.id}:${date}`} clientId={params.id} clientName={name} date={date} />
          <CheckinReminderRow clientId={params.id} name={name} />
        </>
      )}

      <Row gap={Spacing.md} style={{ alignItems: "stretch" }}>
        <Card style={{ flex: 1, gap: 6 }}>
          <Overline color={c.training}>Training</Overline>
          {sessions.length === 0 ? (
            <T variant="footnote">Rest day</T>
          ) : (
            sessions.map((s) => {
              const burn = sessionKcalDetail(profile, s, view.rates);
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole={group ? undefined : "button"}
                  accessibilityHint={
                    group ? undefined : "Message about this session"
                  }
                  disabled={!!group}
                  onPress={() =>
                    messageAbout({
                      type: "session",
                      date,
                      label: `${sessionLabel(s)} ${s.actual_duration_min ?? s.duration_min}′`,
                    })
                  }
                  style={({ pressed }) => ({
                    gap: 1,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <T
                    style={{
                      fontWeight: "600",
                      textDecorationLine: s.missed ? "line-through" : "none",
                    }}
                    numberOfLines={1}
                  >
                    {sessionLabel(s)} ·{" "}
                    {s.actual_duration_min ?? s.duration_min}′
                  </T>
                  <T
                    variant="footnote"
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {s.start_time
                      ? `${formatClock(Number(s.start_time.slice(0, 2)) * 60 + Number(s.start_time.slice(3, 5)))} · `
                      : ""}
                    {s.missed
                      ? "Didn’t happen"
                      : burn
                        ? `${s.actual_kcal != null ? "" : "≈ "}${fmt(burn.net)} kcal`
                        : ""}
                    {!s.missed && s.actual_kcal != null ? " · confirmed" : ""}
                  </T>
                </Pressable>
              );
            })
          )}
        </Card>
        <Pressable
          accessibilityRole={group ? undefined : "button"}
          accessibilityHint={group ? undefined : "Message about their weight"}
          disabled={!latest || !!group}
          onPress={() =>
            latest &&
            messageAbout({
              type: "weight",
              date,
              label: `Weight trend ${latest.trend.toFixed(1)} kg`,
            })
          }
          style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.7 : 1 })}
        >
          <Card style={{ flex: 1, gap: 6 }}>
            <Overline>Weight</Overline>
            {latest ? (
              <>
                <Num size="m" style={{ fontSize: 24, lineHeight: 28 }}>
                  {latest.trend.toFixed(1)}
                  <T variant="footnote"> kg trend</T>
                </Num>
                <T variant="footnote">
                  {view.rate != null
                    ? `${view.rate > 0 ? "+" : "−"}${Math.abs(view.rate).toFixed(2)} kg/week`
                    : "Not enough weigh-ins yet"}
                  {` · goal ${profile.goal === "lose" ? "−" : profile.goal === "gain" ? "+" : ""}${profile.goal === "maintain" ? "maintain" : `${profile.goal_rate_kg_per_week} kg/week`}`}
                </T>
              </>
            ) : (
              <T variant="footnote">No weigh-ins yet</T>
            )}
          </Card>
        </Pressable>
      </Row>

      <Row
        style={{
          justifyContent: "space-between",
          alignItems: "baseline",
          paddingTop: Spacing.md,
          paddingHorizontal: 4,
        }}
      >
        <T variant="title" style={{ fontSize: 20, lineHeight: 25 }}>
          Meals
        </T>
        <T variant="footnote" style={{ fontVariant: ["tabular-nums"] }}>
          {fmt(eaten.kcal)} kcal eaten{diary ? " · diary only" : ""}
        </T>
      </Row>
      {note ? (
        <Card style={{ gap: Spacing.sm }}>
          <Overline>As they wrote it</Overline>
          <T color={c.text}>{note}</T>
        </Card>
      ) : null}
      {note &&
      food.length === 0 &&
      data.plan.length === 0 ? null : food.length === 0 &&
        data.plan.length === 0 ? (
        <Card>
          <T variant="footnote">
            Nothing logged{isToday ? " yet today" : " this day"}.
          </T>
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
              onComment={
                group
                  ? undefined
                  : (label) => messageAbout({ type: "meal", date, label })
              }
            />
          ))}
        </MealTimeline>
      )}

      <Card hero style={{ gap: Spacing.md }}>
        <Overline>The week</Overline>
        <WeekStrip
          days={view.week.days}
          viewedDate={date}
          summary={weekSummary(view.week)}
          interactive={false}
        />
      </Card>
    </Screen>
  );
}
