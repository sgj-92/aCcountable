import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { ChecklistCard, useDayChecklist } from '@/components/coach-checklist';
import { Overline } from '@/components/sheet';
import { Button, Card, ErrorText, Loading, Row, Screen, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { formatLongDay, isValidISODate, today } from '@/lib/dates';
import { lastJourney, loadJourney, rateDay, rememberJourney, replyParams } from '@/lib/journey';
import { EFFORT_LABEL, FOOD_LABEL, MET_LABEL, replyTarget, VERDICT_LABEL, type JourneyDay, type Mood } from '@/lib/journey-logic';

const MOODS: Mood[] = ['on', 'mostly', 'off'];
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-GB');

/** One stop on your journey: what happened (or is planned), and how you felt it went. */
export default function JourneyDayScreen() {
  const c = useTheme();
  const { session } = useAuth();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && isValidISODate(params.date) ? params.date : today();
  const { data, error } = useAsync(async () => {
    const cached = lastJourney();
    const j = cached ?? (await loadJourney(today()));
    if (!cached) rememberJourney(j);
    const item = j.items.find((i) => i.kind === 'day' && i.day.date === date);
    return item?.kind === 'day' ? item.day : null;
  }, date);
  const checklist = useDayChecklist(session?.user.id ?? '', date);
  // Ratings as you change them here (the road reloads when you go back).
  const [rating, setRating] = useState<{ food?: Mood | null; effort?: Mood | null }>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  if (data === undefined) {
    return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  }
  const day: JourneyDay | null = data;
  const coach = day ? replyTarget(day) : null;
  const future = date > today();
  const food = rating.food !== undefined ? rating.food : (day?.food ?? null);
  const effort = rating.effort !== undefined ? rating.effort : (day?.effort ?? null);

  async function rate(kind: 'food' | 'effort', value: Mood) {
    const next = (kind === 'food' ? food : effort) === value ? null : value;
    const before = rating;
    setRating({ ...rating, [kind]: next });
    setSaveError(null);
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    try {
      if (!session) throw new Error('Sign in again to rate your day.');
      await rateDay(session.user.id, date, { [kind]: next });
    } catch (e) {
      setRating(before);
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: date === today() ? 'Today' : formatLongDay(date) }} />
      <Screen padTop={false}>
        {day?.phase ? (
          <View style={{ backgroundColor: c.trainingBg, borderRadius: Radius.lg, padding: Spacing.md, gap: 2 }}>
            <Text style={{ color: c.training, fontSize: 11, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase' }}>
              Week {day.phase.week} of your plan
            </Text>
            <Text style={{ color: c.training, fontSize: 18, fontWeight: '800' }}>{day.phase.name}</Text>
            {day.phase.focus ? <T variant="footnote">{day.phase.focus}</T> : null}
          </View>
        ) : null}

        {!future ? (
          <>
            <Overline>How did it go?</Overline>
            <Card style={{ gap: Spacing.md }}>
              <Rater title="Food" labels={FOOD_LABEL} value={food} onPick={(v) => rate('food', v)} />
              <Rater title="Effort" labels={EFFORT_LABEL} value={effort} onPick={(v) => rate('effort', v)} />
              <T variant="footnote">How you felt the day went, for your journey. Tap again to clear.</T>
              <ErrorText message={saveError} />
            </Card>
          </>
        ) : null}

        {day?.reviews.length ? (
          <>
            <Overline>From your coach</Overline>
            {day.reviews.map((r, i) => (
              <Card key={i} style={{ gap: 4 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T style={{ fontWeight: '700' }}>{r.coach ?? 'Your coach'}</T>
                  {r.verdict ? (
                    <Text style={{ color: r.verdict === 'great' || r.verdict === 'good' ? c.good : r.verdict === 'mixed' ? c.warn : c.alert, fontWeight: '800' }}>
                      {VERDICT_LABEL[r.verdict]}
                    </Text>
                  ) : r.comment ? (
                    <Text style={{ color: c.accentText, fontWeight: '800' }}>Comment</Text>
                  ) : null}
                </Row>
                {r.met ? (
                  <Text style={{ color: { yes: c.good, partly: c.warn, no: c.alert }[r.met], fontWeight: '700' }}>
                    {r.met === 'yes' ? '✓ ' : ''}
                    {MET_LABEL[r.met].charAt(0).toUpperCase() + MET_LABEL[r.met].slice(1)}
                  </Text>
                ) : null}
                {r.comment ? <T>{r.comment}</T> : null}
              </Card>
            ))}
          </>
        ) : null}
        {day?.messages.length ? (
          <Card style={{ gap: 6 }}>
            {day.messages.map((m, i) => (
              <T key={i}>
                <Text style={{ color: m.mine ? c.accentText : c.text, fontWeight: '700' }}>{m.mine ? 'You' : m.who}: </Text>
                {m.text}
              </T>
            ))}
          </Card>
        ) : null}
        {day && coach && session ? (
          <Button
            title={day.messages.some((m) => m.mine) ? 'Carry on the conversation' : `Reply to ${coach.name.split(' ')[0]}`}
            variant="secondary"
            icon="💬"
            style={{ alignSelf: 'flex-start' }}
            onPress={() => router.push({ pathname: '/messages', params: replyParams(coach, date, session.user.id) })}
          />
        ) : null}

        {!future ? <ChecklistCard lists={checklist.active} items={checklist.items} onToggle={checklist.toggle} isToday={date === today()} canAdd /> : null}

        <Overline>{future ? 'Planned' : 'The day'}</Overline>
        <Card style={{ gap: Spacing.sm }}>
          {day?.weight != null ? (
            <Fact glyph="⚖️" text={`${day.weight.toFixed(1)} kg`} sub={day.weightHabit ? 'Habit only: not counted for tracking' : day.weightChange ? `${day.weightChange < 0 ? '↓' : '↑'} ${Math.abs(day.weightChange).toFixed(1)} kg since the last weigh-in` : undefined} />
          ) : null}
          {(future ? [] : (day?.training ?? [])).map((t, i) => (
            <Fact
              key={`t${i}`}
              glyph={t.missed ? '⏭️' : '🏋️'}
              text={t.missed ? `${t.label} · didn’t happen` : `${t.label} · ${t.minutes} min`}
              sub={t.missed ? 'Planned, then marked as didn’t happen' : t.intensity[0].toUpperCase() + t.intensity.slice(1)}
            />
          ))}
          {(day?.planned ?? []).map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/plan-session', params: { id: p.id } })}>
              <Fact
                glyph={p.status === 'done' ? '✅' : p.status === 'skipped' ? '⏭️' : '📅'}
                text={`${p.label} · ${p.minutes} min`}
                sub={`${p.intensity[0].toUpperCase() + p.intensity.slice(1)} · ${p.status === 'done' ? 'done' : p.status === 'skipped' ? 'skipped' : future ? 'from your plan' : date === today() ? 'today' : 'missed'}  ›`}
              />
            </Pressable>
          ))}
          {day?.dayTypes.length ? <Fact glyph="🗂️" text={day.dayTypes.join(' + ')} sub="Day type" /> : null}
          {!future && (day?.eaten ?? 0) > 0 ? (
            <Fact glyph="🍽️" text={`${fmtInt(day!.eaten!)} kcal eaten`} sub={day!.target ? `Target ${fmtInt(day!.target)} kcal${day!.closed ? ' · day closed' : ''}` : undefined} />
          ) : null}
          {!day || (day.weight == null && !day.training.length && !day.planned.length && !day.dayTypes.length && !(day.eaten ?? 0)) ? (
            <T variant="footnote">{future ? 'Nothing planned for this day yet.' : 'Nothing recorded for this day.'}</T>
          ) : null}
        </Card>

        {!future ? <Button title="Open this day's diary" variant="secondary" onPress={() => router.navigate({ pathname: '/', params: { date } })} /> : null}
      </Screen>
    </View>
  );
}

function Fact({ glyph, text, sub }: { glyph: string; text: string; sub?: string }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: Spacing.sm, alignItems: 'center', minHeight: 36 }}>
      <Text style={{ fontSize: 18, width: 26, textAlign: 'center' }}>{glyph}</Text>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 15, fontWeight: '600' }}>{text}</Text>
        {sub ? <Text style={{ color: c.text2, fontSize: 13 }}>{sub}</Text> : null}
      </View>
    </View>
  );
}

function Rater({ title, labels, value, onPick }: { title: string; labels: Record<Mood, string>; value: Mood | null; onPick: (v: Mood) => void }) {
  const c = useTheme();
  const colour = { on: [c.good, c.goodBg], mostly: [c.warn, c.warnBg], off: [c.alert, c.alertBg] } as const;
  const face = { on: '😊', mostly: '😐', off: '😕' } as const;
  return (
    <View style={{ gap: 6 }}>
      <T style={{ fontWeight: '700' }}>{title}</T>
      <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
        {MOODS.map((m) => {
          const on = value === m;
          return (
            <Pressable
              key={m}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${title}: ${labels[m]}`}
              onPress={() => onPick(m)}
              style={({ pressed }) => ({
                flex: 1,
                alignItems: 'center',
                gap: 2,
                paddingVertical: 10,
                borderRadius: Radius.md,
                borderWidth: 2,
                borderColor: on ? colour[m][0] : 'transparent',
                backgroundColor: on ? colour[m][1] : pressed ? c.pressed : c.raised,
              })}>
              <Text style={{ fontSize: 20 }}>{face[m]}</Text>
              <Text style={{ color: on ? colour[m][0] : c.text2, fontSize: 12.5, fontWeight: '700' }}>{labels[m]}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
