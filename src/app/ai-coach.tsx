import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CoachWorkoutCard } from '@/components/coach-workout-card';
import { Icon } from '@/components/icon';
import { MessageInput } from '@/components/message-input';
import { showMenu } from '@/components/menu';
import { Button, ErrorText, Loading, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import {
  applyProposal,
  archiveCoachThread,
  askCoach,
  declineProposal,
  deleteCoachThread,
  getActivePlan,
  getCoachThread,
  getDraftPlan,
  latestCoachThread,
  listCoachChat,
  renameCoachThread,
  retryReply,
  startDraftPlan,
  waitForReply,
  type CoachChatMessage,
  type CoachProposal,
  type CoachThread,
} from '@/lib/training-plan';
import { coachBlocks, touchesDraft, type TrainingPlan } from '@/lib/training-plan-logic';

const STARTERS = [
  'Help me plan 12 weeks to lose weight and get better at padel',
  'I missed today’s session',
  'I played padel instead of my planned session',
  'I’m tired and sore this week, can we ease off?',
];

/**
 * The AI training coach: talk your training through with it, like a chat, until it drafts a plan
 * for a set number of weeks; keep shaping the draft, then start it. After that, tell it when things
 * change and it suggests changes for you to apply. Opened with `prefill` to start a message
 * ("I missed…"), or `send` to send one straight away ("I can't do today's session").
 * One conversation at a time: `thread` opens that one, `new` a fresh one, and otherwise your latest.
 * The coach finishes replies in the background, so a reply shows as "thinking" until it lands.
 */
export default function AiCoachScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { ref: keyboardRef, inset: keyboardInset } = useKeyboardInset();
  const params = useLocalSearchParams<{ prefill?: string; send?: string; thread?: string; new?: string }>();
  // The conversation: undefined while finding it, null for a new one (made by the first message).
  const [threadId, setThreadId] = useState<string | null | undefined>(params.thread ?? (params.new ? null : undefined));
  const [thread, setThread] = useState<CoachThread | null>(null);
  const [messages, setMessages] = useState<CoachChatMessage[] | null>(null);
  const [text, setText] = useState(params.prefill ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  const autoSent = useRef(false);
  // The draft plan you're talking through (if any) and the plan it would replace.
  const [plans, setPlans] = useState<{ draft: TrainingPlan | null; active: TrainingPlan | null }>({ draft: null, active: null });
  const [starting, setStarting] = useState(false);

  const sendingRef = useRef(false);
  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Opened from the chats list or a link: follow the conversation it names.
  const [linked, setLinked] = useState({ thread: params.thread, fresh: params.new });
  if (params.thread !== linked.thread || params.new !== linked.fresh) {
    setLinked({ thread: params.thread, fresh: params.new });
    setThreadId(params.thread ?? (params.new ? null : undefined));
    setMessages(null);
    setThread(null);
  }
  // No conversation named: carry on with your latest.
  useEffect(() => {
    if (threadId !== undefined) return;
    latestCoachThread().then(
      (t) => setThreadId(t?.id ?? null),
      () => setThreadId(null),
    );
  }, [threadId]);

  const loadPlans = useCallback(() => {
    Promise.all([getDraftPlan(), getActivePlan()]).then(
      ([draft, active]) => setPlans({ draft, active }),
      () => {},
    );
  }, []);
  // On opening, and coming back from the plan screen (where you may have started or thrown away
  // the draft, which adds the coach's note to the chat).
  const loadChat = useCallback(() => {
    if (threadId === undefined) return;
    if (threadId === null) {
      setMessages((m) => m ?? []);
      return;
    }
    getCoachThread(threadId).then(setThread, () => {});
    listCoachChat(threadId).then(
      (ms) => {
        setMessages(ms);
        // A reply still being worked out (you left and came back): wait for it.
        const last = ms[ms.length - 1];
        if (last?.status === 'thinking' && !sendingRef.current) follow(last.id);
      },
      (e) => {
        setMessages((m) => m ?? []);
        setError(e instanceof Error ? e.message : String(e));
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);
  useFocusEffect(
    useCallback(() => {
      loadPlans();
      if (sendingRef.current) return;
      loadChat();
    }, [loadPlans, loadChat]),
  );

  /** Waits for a reply the coach is working out, then shows it. */
  async function follow(id: string) {
    setSending(true);
    try {
      const reply = await waitForReply(id, { isCancelled: () => !mounted.current });
      if (!mounted.current) return;
      if (!reply) {
        setError('Still waiting for the coach. Its reply will show here when it’s ready.');
        return;
      }
      // A new suggestion replaces any earlier one still waiting.
      const replaced = (x: CoachChatMessage) => (reply.proposal && x.id !== reply.id && x.proposal?.status === 'pending' ? { ...x, proposal: { ...x.proposal, status: 'replaced' as const } } : x);
      setMessages((m) => (m ?? []).map((x) => (x.id === id ? reply : replaced(x))));
      if (reply.changes?.length) loadPlans();
    } finally {
      if (mounted.current) setSending(false);
    }
  }

  async function send(body = text) {
    const message = body.trim();
    if (!message || sending || threadId === undefined) return;
    setSending(true);
    setError(null);
    setText('');
    const mine: CoachChatMessage = { id: `local-${Date.now()}`, role: 'user', content: message, changes: [], created_at: new Date().toISOString() };
    setMessages((m) => [...(m ?? []), mine]);
    try {
      const r = await askCoach(message, today(), threadId);
      if (r.threadId !== threadId) {
        setThreadId(r.threadId);
        getCoachThread(r.threadId).then(setThread, () => {});
      }
      setMessages((m) => [...(m ?? []), r.reply]);
      if (r.reply.status === 'thinking') await follow(r.reply.id);
      else if (r.reply.changes?.length) loadPlans();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mounted.current) setSending(false);
    }
  }

  /** A reply that failed: ask again. */
  async function retry(m: CoachChatMessage) {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const r = await retryReply(m.id, today());
      setMessages((ms) => (ms ?? []).map((x) => (x.id === m.id ? r.reply : x)));
      if (r.reply.status === 'thinking') await follow(r.reply.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mounted.current) setSending(false);
    }
  }

  // Opened to send a message straight away (e.g. "I can't do today's session"), once the chat is in.
  const loaded = messages !== null && threadId !== undefined;
  useEffect(() => {
    if (!params.send || autoSent.current || !loaded) return;
    autoSent.current = true;
    send(params.send);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.send, loaded]);

  async function answer(m: CoachChatMessage, action: 'apply' | 'decline') {
    if (answering) return;
    setAnswering(m.id);
    setError(null);
    try {
      const r = action === 'apply' ? await applyProposal(m.id, today()) : await declineProposal(m.id, today());
      setMessages((ms) => [...(ms ?? []).map((x) => (x.id === m.id ? { ...x, proposal: r.proposal } : x)), r.reply]);
      if (action === 'decline') input.current?.focus();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      loadChat();
    } finally {
      setAnswering(null);
    }
  }

  const start = () => {
    const draft = plans.draft;
    if (!draft || starting) return;
    const go = async () => {
      setStarting(true);
      setError(null);
      try {
        const { reply } = await startDraftPlan(today(), threadId);
        if (reply.thread_id && reply.thread_id === threadId) setMessages((m) => [...(m ?? []), reply]);
        loadPlans();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setStarting(false);
      }
    };
    Alert.alert(
      `Start “${draft.name}”?`,
      plans.active
        ? `It goes on your Plan and Today, and takes over from “${plans.active.name}”. What you’ve already done stays in your history.`
        : 'It goes on your Plan and Today. You can still change it with the coach as you go.',
      [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Start', onPress: go },
      ],
    );
  };

  const title = threadId === null ? 'New chat' : thread?.title ?? 'Coach';
  const rename = () => {
    if (!thread) return;
    const go = (t: string | null | undefined) =>
      t && renameCoachThread(thread.id, t).then(() => setThread({ ...thread, title: t.trim().slice(0, 80) }), (e) => setError(e instanceof Error ? e.message : String(e)));
    if (Platform.OS === 'ios') Alert.prompt('Rename this chat', undefined, go, 'plain-text', thread.title);
    else if (Platform.OS === 'web') go(window.prompt('Rename this chat', thread.title));
  };
  const more = () =>
    showMenu(
      [
        { label: 'New chat', onPress: () => router.replace({ pathname: '/ai-coach', params: { new: String(Date.now()) } }) },
        { label: 'All chats', onPress: () => router.push('/coach-chats') },
        { label: 'See the plan', onPress: () => router.push('/training-plan') },
        ...(plans.draft ? [{ label: 'Review the draft', onPress: () => router.push({ pathname: '/training-plan', params: { draft: '1' } }) }] : []),
        ...(thread && Platform.OS !== 'android' ? [{ label: 'Rename this chat', onPress: rename }] : []),
        ...(thread
          ? [
              {
                label: 'Archive this chat',
                onPress: () =>
                  archiveCoachThread(thread.id).then(
                    () => router.replace({ pathname: '/ai-coach', params: { new: String(Date.now()) } }),
                    (e) => setError(e instanceof Error ? e.message : String(e)),
                  ),
              },
              {
                label: 'Delete this chat',
                destructive: true,
                onPress: () =>
                  Alert.alert('Delete this chat?', plans.draft ? 'Its messages go for good. Your plan and the draft stay as they are.' : 'Its messages go for good. Your plan stays as it is.', [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: () =>
                        deleteCoachThread(thread.id).then(
                          () => router.replace({ pathname: '/ai-coach', params: { new: String(Date.now()) } }),
                          (e) => setError(e instanceof Error ? e.message : String(e)),
                        ),
                    },
                  ]),
              },
            ]
          : []),
      ],
      title,
    );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="All chats" onPress={() => router.push('/coach-chats')} hitSlop={10}>
                <Icon name="list" size={22} color={c.text} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={more} hitSlop={10}>
                <Icon name="more" size={22} color={c.text} />
              </Pressable>
            </View>
          ),
        }}
      />
      {/* The keyboard's overlap is measured rather than guessed: in a page sheet a fixed offset
          left a big gap above the keyboard. */}
      <View ref={keyboardRef} style={{ flex: 1, paddingBottom: keyboardInset }}>
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: Spacing.lg, gap: Spacing.md, flexGrow: 1, justifyContent: 'flex-end' }}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          onLayout={() => scroll.current?.scrollToEnd({ animated: false })}
          // Clears the header, which the screen is laid out under from iOS 26 (the composer is
          // below this scroll view, so there's nothing to inset at the bottom).
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustContentInsets={false}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled">
          {!messages ? (
            <Loading />
          ) : messages.length === 0 ? (
            <View style={{ gap: Spacing.md, paddingBottom: Spacing.md }}>
              <View style={{ gap: 6, paddingHorizontal: 4 }}>
                <T variant="headline">Your training coach</T>
                <T variant="footnote">
                  Talk it through like you would in a chat: what you’re aiming for, the days you can train, what you enjoy.
                  It asks what it needs, then drafts the next 8, 10 or 12 weeks day by day. Shape the draft together, and
                  start it when it feels right. After that it changes the plan with you when you miss a day or do
                  something else.
                </T>
              </View>
              {STARTERS.map((s) => (
                <Pressable
                  key={s}
                  accessibilityRole="button"
                  onPress={() => setText(s)}
                  style={({ pressed }) => ({ padding: 14, borderRadius: 16, backgroundColor: pressed ? c.pressed : c.surface })}>
                  <T color={c.text}>{s}</T>
                </Pressable>
              ))}
            </View>
          ) : (
            messages.map((m) => (
              <Bubble key={m.id} message={m} answering={answering === m.id} onAnswer={(a) => answer(m, a)} onRetry={() => retry(m)} retrying={sending} />
            ))
          )}
          {sending && !messages?.some((m) => m.status === 'thinking') ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, alignSelf: 'flex-start', padding: 12, borderRadius: 18, backgroundColor: c.surface }}>
              <ActivityIndicator color={c.text2} />
              <T variant="footnote">Thinking it through… drafting a plan can take a minute.</T>
            </View>
          ) : null}
        </ScrollView>

        <View
          style={{
            paddingHorizontal: Spacing.lg,
            paddingTop: Spacing.sm,
            paddingBottom: keyboardInset > 0 ? Spacing.sm : Math.max(insets.bottom, Spacing.sm),
            borderTopWidth: 1,
            borderTopColor: c.line,
            backgroundColor: c.bg,
            gap: 6,
          }}>
          <ErrorText message={error} />
          {plans.draft ? <DraftBar plan={plans.draft} onStart={start} starting={starting} disabled={sending} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm }}>
            <MessageInput
              ref={input}
              value={text}
              onChangeText={setText}
              placeholder="Message your coach…"
              maxLength={4000}
              accessibilityLabel="Message your coach"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              onPress={() => send()}
              disabled={!text.trim() || sending}
              style={({ pressed }) => ({
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: c.accent,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: !text.trim() || sending ? 0.4 : pressed ? 0.7 : 1,
              })}>
              <Icon name="chevron-right" size={22} color={c.onAccent} strokeWidth={2.6} />
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

/** Above the message box while there's a draft: what it is, a look at it, and Start. */
function DraftBar({ plan, onStart, starting, disabled }: { plan: TrainingPlan; onStart: () => void; starting: boolean; disabled: boolean }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Draft plan, ${plan.name}. Review it`}
        onPress={() => router.push({ pathname: '/training-plan', params: { draft: '1' } })}
        hitSlop={6}
        style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.6 : 1 })}>
        <T variant="footnote">
          Draft · not started ·{' '}
          <T variant="footnote" color={c.accent} style={{ fontWeight: '600' }}>
            Review ›
          </T>
        </T>
        <T numberOfLines={1} style={{ fontWeight: '700' }}>
          {plan.name}
        </T>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start this plan"
        onPress={onStart}
        disabled={starting || disabled}
        style={({ pressed }) => ({
          height: 36,
          paddingHorizontal: 16,
          borderRadius: 18,
          backgroundColor: c.accent,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: starting || disabled ? 0.5 : pressed ? 0.7 : 1,
        })}>
        {starting ? <ActivityIndicator color={c.onAccent} /> : <T color={c.onAccent} style={{ fontWeight: '700' }}>Start</T>}
      </Pressable>
    </View>
  );
}

/** The changes the coach suggests to your plan, with Apply and Not quite while they're waiting. */
function ProposalCard({ proposal, busy, onAnswer }: { proposal: CoachProposal; busy: boolean; onAnswer: (action: 'apply' | 'decline') => void }) {
  const c = useTheme();
  const pending = proposal.status === 'pending';
  const done = proposal.status === 'applied';
  return (
    <View style={{ gap: 8, padding: 12, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: pending ? c.accentLine : c.line }}>
      <T variant="footnote" style={{ fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' }}>
        {done ? 'Changes made' : 'Suggested changes'}
      </T>
      {proposal.changes.slice(0, 10).map((ch, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', opacity: pending || done ? 1 : 0.6 }}>
          {done ? <Icon name="check" size={14} color={c.good} strokeWidth={2.6} /> : <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 7, marginHorizontal: 4, backgroundColor: c.accent }} />}
          <T variant="footnote" color={c.text} style={{ flex: 1, fontWeight: '600' }}>
            {ch.text}
          </T>
        </View>
      ))}
      {proposal.changes.length > 10 ? <T variant="footnote">and {proposal.changes.length - 10} more</T> : null}
      {pending ? (
        <Row gap={Spacing.sm}>
          <Button title="Apply changes" size="S" loading={busy} onPress={() => onAnswer('apply')} style={{ flex: 1 }} />
          <Button title="Not quite" size="S" variant="secondary" disabled={busy} onPress={() => onAnswer('decline')} style={{ flex: 1 }} />
        </Row>
      ) : done ? (
        <Pressable accessibilityRole="button" accessibilityHint="Opens your training plan" onPress={() => router.push('/training-plan')} hitSlop={6}>
          <T variant="footnote">
            Applied to your plan.{' '}
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
              See the plan ›
            </T>
          </T>
        </Pressable>
      ) : (
        <T variant="footnote">{proposal.status === 'declined' ? 'Not applied. Your plan stayed as it was.' : 'Replaced by a newer suggestion.'}</T>
      )}
    </View>
  );
}

function Bubble({
  message: m,
  answering,
  onAnswer,
  onRetry,
  retrying,
}: {
  message: CoachChatMessage;
  answering: boolean;
  onAnswer: (action: 'apply' | 'decline') => void;
  onRetry: () => void;
  retrying: boolean;
}) {
  const c = useTheme();
  if (m.status === 'thinking') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, alignSelf: 'flex-start', width: '94%', padding: 12, borderRadius: 18, backgroundColor: c.surface }}>
        <ActivityIndicator color={c.text2} />
        <T variant="footnote" style={{ flexShrink: 1 }}>
          Thinking it through… drafting a plan can take a minute or two. You can leave and come back.
        </T>
      </View>
    );
  }
  if (m.status === 'failed') {
    return (
      <View style={{ gap: 8, alignSelf: 'flex-start', width: '94%', padding: 12, borderRadius: 18, borderWidth: 1, borderColor: c.line }}>
        <T variant="footnote" color={c.danger} style={{ flexShrink: 1 }}>
          {m.content}
        </T>
        <Button title="Try again" size="S" variant="secondary" loading={retrying} disabled={retrying} onPress={onRetry} style={{ alignSelf: 'flex-start' }} />
      </View>
    );
  }
  const mine = m.role === 'user';
  const draft = touchesDraft(m.changes);
  const color = mine ? c.onAccent : c.text;
  return (
    // Coach replies get a set width: sized to their content, the wrapping text measured as zero wide
    // on iOS and Android and wrapped after every letter.
    <View style={[{ gap: 6 }, mine ? { alignSelf: 'flex-end', maxWidth: '84%' } : { alignSelf: 'flex-start', width: '94%' }]}>
      <View
        style={{
          backgroundColor: mine ? c.accent : c.surface,
          borderRadius: 18,
          borderBottomRightRadius: mine ? 6 : 18,
          borderBottomLeftRadius: mine ? 18 : 6,
          paddingHorizontal: 14,
          paddingVertical: 10,
          gap: 6,
        }}>
        {mine ? (
          <Text style={{ color, fontSize: 16, lineHeight: 22 }}>{m.content}</Text>
        ) : (
          coachBlocks(m.content).map((b, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 6, paddingLeft: b.bullet ? 4 : 0 }}>
              {b.bullet ? <Text style={{ color, fontSize: 16, lineHeight: 22 }}>•</Text> : null}
              <Text style={{ color, fontSize: 16, lineHeight: 22, flexShrink: 1 }}>
                {b.parts.map((p, j) => (
                  <Text key={j} style={p.bold ? { fontWeight: '700' } : undefined}>
                    {p.text}
                  </Text>
                ))}
              </Text>
            </View>
          ))
        )}
      </View>
      {m.proposal?.changes.length ? <ProposalCard proposal={m.proposal} busy={answering} onAnswer={onAnswer} /> : null}
      {m.workout?.exercises?.length ? <CoachWorkoutCard chatId={m.id} workout={m.workout} /> : null}
      {m.changes?.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={draft ? 'Opens the draft plan' : 'Opens your training plan'}
          onPress={() => router.push(draft ? { pathname: '/training-plan', params: { draft: '1' } } : '/training-plan')}
          style={({ pressed }) => ({ gap: 4, padding: 12, borderRadius: 14, backgroundColor: pressed ? c.pressed : c.accentBg })}>
          {m.changes.slice(0, 8).map((ch, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
              <Icon name="check" size={14} color={c.accentText} strokeWidth={2.6} />
              <T variant="footnote" color={c.accentText} style={{ flex: 1, fontWeight: '600' }}>
                {ch.text}
              </T>
            </View>
          ))}
          {m.changes.length > 8 ? (
            <T variant="footnote" color={c.accentText}>
              and {m.changes.length - 8} more
            </T>
          ) : null}
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
            {draft ? 'Review the draft ›' : 'See the plan ›'}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}
