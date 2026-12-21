import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { SessionRow } from '@/components/plan-session-row';
import { Overline } from '@/components/sheet';
import { StatusPill } from '@/components/tiles';
import { Button, Card, ErrorText, Loading, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { listSessions } from '@/lib/api';
import { addDays, formatDay, today } from '@/lib/dates';
import {
  completePlanSession,
  getActivePlan,
  getDraftPlan,
  latestCoachMessage,
  listPlanSessions,
  syncPlanWithLogged,
  updatePlanSession,
  type CoachChatMessage,
} from '@/lib/training-plan';
import {
  coachBlocks,
  phaseFor,
  planEnd,
  planProgress,
  planWeek,
  weekStrip,
  type DayMark,
  type PlanSession,
  type TrainingPlan,
} from '@/lib/training-plan-logic';

const STARTERS = [
  'Help me plan 12 weeks to lose weight and get better at padel',
  'I want to get stronger, 3 days a week',
  'What would a sensible plan look like for me?',
];

/**
 * The Training half of the Plan tab: your plan's week, the chosen day's sessions with quick ways
 * to say how they went, and a box to talk to the coach. Before there's a plan, it starts the
 * conversation; while there's a draft, it points you to it.
 */
export function PlanTraining({ date, onPickDate, refreshKey }: { date: string; onPickDate: (d: string) => void; refreshKey: number }) {
  const now = today();
  const { data, error, reload } = useAsync(async () => {
    const [plan, draft, last] = await Promise.all([getActivePlan(), getDraftPlan(), latestCoachMessage()]);
    let sessions: PlanSession[] = [];
    if (plan) {
      sessions = await listPlanSessions(plan.id);
      // Training you logged (or Health / WHOOP brought in) ticks off the sessions it did.
      const logged = await listSessions(plan.start_date, now).catch(() => []);
      if (await syncPlanWithLogged(sessions, logged, now).catch(() => 0)) sessions = await listPlanSessions(plan.id);
    }
    return { plan, draft, last, sessions };
  }, `plan-training:${refreshKey}`);

  if (!data) return error ? <ErrorText message={error} /> : <Loading />;
  const { plan, draft, last, sessions } = data;

  if (!plan) {
    return (
      <View style={{ gap: Spacing.lg }}>
        {draft ? (
          <DraftCard draft={draft} />
        ) : (
          <Card hero style={{ gap: Spacing.sm }}>
            <T variant="headline">Plan your training with your coach</T>
            <T variant="footnote">
              Talk it through like you would in a chat: your goals, the days you can train, what you enjoy. When it knows
              enough it drafts 8, 10 or 12 weeks, day by day. Shape it together, then start it.
            </T>
          </Card>
        )}
        <CoachBox last={last} starters={draft ? undefined : STARTERS} />
      </View>
    );
  }

  return (
    <View style={{ gap: Spacing.lg }}>
      <PlanHero plan={plan} sessions={sessions} now={now} />
      {draft ? <DraftBanner draft={draft} /> : null}
      <WeekStrip sessions={sessions} date={date} now={now} plan={plan} onPick={onPickDate} />
      <DaySessions plan={plan} sessions={sessions} date={date} now={now} onChanged={reload} onPickDate={onPickDate} />
      <CoachBox last={last} />
    </View>
  );
}

function PlanHero({ plan, sessions, now }: { plan: TrainingPlan; sessions: PlanSession[]; now: string }) {
  const c = useTheme();
  const week = planWeek(plan, now);
  const phase = phaseFor(plan, Math.min(Math.max(week, 1), plan.weeks));
  const progress = planProgress(sessions, now);
  const line =
    week < 1
      ? `Starts ${formatDay(plan.start_date)} · ${plan.weeks} weeks`
      : week > plan.weeks
        ? `Finished ${formatDay(planEnd(plan))}`
        : `Week ${week} of ${plan.weeks}${phase ? ` · ${phase.name}` : ''} · ends ${formatDay(planEnd(plan))}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${plan.name}. ${line}. Opens the full plan`} onPress={() => router.push('/training-plan')}>
      <Card hero style={{ gap: Spacing.sm }}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }} gap={Spacing.sm}>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="headline">{plan.name}</T>
            <T variant="footnote">{line}</T>
          </View>
          <Icon name="chevron-right" size={18} color={c.text3} />
        </Row>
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
      </Card>
    </Pressable>
  );
}

function DraftCard({ draft }: { draft: TrainingPlan }) {
  return (
    <Card hero style={{ gap: Spacing.sm }}>
      <View style={{ alignSelf: 'flex-start' }}>
        <StatusPill label="Draft · not started" tone="plain" />
      </View>
      <T variant="headline">{draft.name}</T>
      <T variant="footnote">
        {draft.weeks} weeks{draft.summary ? ` · ${draft.summary}` : ''}
      </T>
      <Button title="Review and start" onPress={() => router.push({ pathname: '/training-plan', params: { draft: '1' } })} />
    </Card>
  );
}

function DraftBanner({ draft }: { draft: TrainingPlan }) {
  const c = useTheme();
  return (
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
  );
}

const MARK_LABEL: Record<DayMark, string> = { rest: 'rest', done: 'done', missed: 'missed', planned: 'to do', skipped: 'skipped' };

/** Monday to Sunday around the chosen day: tap a day to see it. */
function WeekStrip({ sessions, date, now, plan, onPick }: { sessions: PlanSession[]; date: string; now: string; plan: TrainingPlan; onPick: (d: string) => void }) {
  const c = useTheme();
  const days = weekStrip(sessions, date, now);
  const week = planWeek(plan, date);
  return (
    <View style={{ gap: 6 }}>
      <Overline>{week >= 1 && week <= plan.weeks ? `Week ${week}` : 'This week'}</Overline>
      <Row style={{ justifyContent: 'space-between' }}>
        {days.map((d) => {
          const on = d.date === date;
          const dot = d.mark === 'done' ? c.good : d.mark === 'missed' ? c.alert : d.mark === 'planned' ? c.accent : d.mark === 'skipped' ? c.text3 : 'transparent';
          return (
            <Pressable
              key={d.date}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${formatDay(d.date)}, ${d.count ? `${d.count} session${d.count === 1 ? '' : 's'}, ${MARK_LABEL[d.mark]}` : 'rest'}`}
              onPress={() => onPick(d.date)}
              style={({ pressed }) => ({
                width: 42,
                paddingVertical: 8,
                borderRadius: 14,
                alignItems: 'center',
                gap: 4,
                backgroundColor: on ? c.accent : pressed ? c.pressed : c.surface,
              })}>
              <T variant="caption" color={on ? c.onAccent : c.text2}>
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'][days.indexOf(d)]}
              </T>
              <T style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }} color={on ? c.onAccent : d.date === now ? c.accentText : c.text}>
                {Number(d.date.slice(8, 10))}
              </T>
              {d.mark === 'done' ? (
                <Icon name="check" size={10} color={on ? c.onAccent : c.good} strokeWidth={3.2} />
              ) : (
                <View style={{ width: 6, height: 6, borderRadius: 3, marginVertical: 2, backgroundColor: on && d.mark !== 'rest' ? c.onAccent : dot }} />
              )}
            </Pressable>
          );
        })}
      </Row>
    </View>
  );
}

/** The chosen day's sessions, with Done / Skipped and the coach for anything still open. */
function DaySessions({
  plan,
  sessions,
  date,
  now,
  onChanged,
  onPickDate,
}: {
  plan: TrainingPlan;
  sessions: PlanSession[];
  date: string;
  now: string;
  onChanged: () => void;
  onPickDate: (d: string) => void;
}) {
  const c = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const own = sessions.filter((s) => s.date === date).sort((a, b) => a.position - b.position);
  const open = own.filter((s) => s.status === 'planned');
  const missedYesterday = date === now ? sessions.filter((s) => s.date === addDays(now, -1) && s.status === 'planned') : [];
  const inPlan = date >= plan.start_date && date <= planEnd(plan);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setActionError(null);
    try {
      await fn();
      onChanged();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }
  const coach = (send: string) => router.push({ pathname: '/ai-coach', params: { send } });

  return (
    <View style={{ gap: Spacing.sm }}>
      <Overline>{date === now ? `Today · ${formatDay(date)}` : formatDay(date)}</Overline>
      {missedYesterday.length ? (
        <Pressable accessibilityRole="button" onPress={() => onPickDate(addDays(now, -1))}>
          <Row gap={Spacing.sm} style={{ padding: 12, borderRadius: 14, backgroundColor: c.infoBg }}>
            <T variant="footnote" color={c.text} style={{ flex: 1 }}>
              Yesterday’s <T variant="footnote" style={{ fontWeight: '700' }}>{missedYesterday.map((s) => s.title).join(' and ')}</T> isn’t logged.
            </T>
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
              Sort it ›
            </T>
          </Row>
        </Pressable>
      ) : null}
      {!inPlan ? (
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          {date < plan.start_date ? `Your plan starts ${formatDay(plan.start_date)}.` : `Your plan finished ${formatDay(planEnd(plan))}.`}
        </T>
      ) : own.length === 0 ? (
        <View style={{ padding: Spacing.lg, borderRadius: 18, backgroundColor: c.surface }}>
          <T variant="footnote">Rest day. Recovery is part of the plan.</T>
        </View>
      ) : (
        own.map((s) => <SessionRow key={s.id} session={s} />)
      )}
      {open.length && date <= now ? (
        <View style={{ gap: Spacing.sm }}>
          <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
            <Button title={open.length > 1 ? 'Did them' : 'Did it'} size="S" loading={busy === 'done'} disabled={!!busy} onPress={() => run('done', async () => { for (const s of open) await completePlanSession(s); })} />
            <Button title="Skipped" size="S" variant="secondary" loading={busy === 'skip'} disabled={!!busy} onPress={() => run('skip', async () => { for (const s of open) await updatePlanSession(s.id, { status: 'skipped' }); })} />
            {date === now ? (
              <Button title="Can’t do it today" size="S" variant="secondary" disabled={!!busy} onPress={() => coach(`I can’t do today’s ${open.map((s) => s.title).join(' and ')} as planned. What should I do instead?`)} />
            ) : (
              <Button title="Rework my week" size="S" variant="secondary" disabled={!!busy} onPress={() => coach(`I missed ${open.map((s) => s.title).join(' and ')} on ${formatDay(date)}. Can you rework the next few days around it?`)} />
            )}
          </Row>
          <ErrorText message={actionError} />
        </View>
      ) : null}
    </View>
  );
}

/** Type to the coach from here (it opens the chat with your message sent); its latest reply above. */
function CoachBox({ last, starters }: { last: CoachChatMessage | null; starters?: string[] }) {
  const c = useTheme();
  const [text, setText] = useState('');
  const send = (message: string) => {
    const m = message.trim();
    if (!m) return;
    setText('');
    router.push({ pathname: '/ai-coach', params: { send: m } });
  };
  const waiting = last?.proposal?.status === 'pending';
  const preview = last
    ? coachBlocks(last.content)
        .map((b) => b.parts.map((p) => p.text).join(''))
        .join(' ')
    : '';
  return (
    <View style={{ gap: Spacing.sm }}>
      <Row style={{ justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <Overline>Your coach</Overline>
        {last ? (
          <Row gap={Spacing.lg}>
            <Pressable accessibilityRole="button" onPress={() => router.push('/coach-chats')} hitSlop={8}>
              <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                All chats
              </T>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/ai-coach', params: { new: String(Date.now()) } })} hitSlop={8}>
              <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
                New chat
              </T>
            </Pressable>
          </Row>
        ) : null}
      </Row>
      {last ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens the conversation with your coach"
          onPress={() => router.push(last.thread_id ? { pathname: '/ai-coach', params: { thread: last.thread_id } } : '/ai-coach')}
          style={({ pressed }) => ({ gap: 6, padding: 14, borderRadius: 18, backgroundColor: pressed ? c.pressed : c.surface, borderWidth: waiting ? 1 : 0, borderColor: c.accentLine })}>
          {waiting ? (
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
              Suggested changes waiting for you · Review ›
            </T>
          ) : null}
          <T variant="footnote" color={c.text} numberOfLines={3}>
            {preview}
          </T>
        </Pressable>
      ) : null}
      {starters?.map((s) => (
        <Pressable
          key={s}
          accessibilityRole="button"
          onPress={() => send(s)}
          style={({ pressed }) => ({ padding: 14, borderRadius: 16, backgroundColor: pressed ? c.pressed : c.surface })}>
          <T color={c.text}>{s}</T>
        </Pressable>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={last ? 'Tell your coach how it’s going…' : 'Or tell the coach what you’re after…'}
          placeholderTextColor={c.text3}
          selectionColor={c.accentLine}
          multiline
          maxLength={4000}
          accessibilityLabel="Message your coach"
          style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, backgroundColor: c.raised, color: c.text, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontSize: 16 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send to your coach"
          onPress={() => send(text)}
          disabled={!text.trim()}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: c.accent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: !text.trim() ? 0.4 : pressed ? 0.7 : 1,
          })}>
          <Icon name="chevron-right" size={22} color={c.onAccent} strokeWidth={2.6} />
        </Pressable>
      </View>
    </View>
  );
}
