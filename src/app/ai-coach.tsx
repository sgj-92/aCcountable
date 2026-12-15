import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { ErrorText, Loading, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import { askCoach, clearCoachChat, getActivePlan, getDraftPlan, listCoachChat, startDraftPlan, type CoachChatMessage } from '@/lib/training-plan';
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
 * change and it adjusts the plan. Opened with `prefill` to start a message ("I missed…").
 */
export default function AiCoachScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ prefill?: string }>();
  const [messages, setMessages] = useState<CoachChatMessage[] | null>(null);
  const [text, setText] = useState(params.prefill ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  // The draft plan you're talking through (if any) and the plan it would replace.
  const [plans, setPlans] = useState<{ draft: TrainingPlan | null; active: TrainingPlan | null }>({ draft: null, active: null });
  const [starting, setStarting] = useState(false);

  const sendingRef = useRef(false);
  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);

  const loadPlans = useCallback(() => {
    Promise.all([getDraftPlan(), getActivePlan()]).then(
      ([draft, active]) => setPlans({ draft, active }),
      () => {},
    );
  }, []);
  // On opening, and coming back from the plan screen (where you may have started or thrown away
  // the draft, which adds the coach's note to the chat).
  useFocusEffect(
    useCallback(() => {
      loadPlans();
      if (sendingRef.current) return;
      listCoachChat().then(setMessages, (e) => {
        setMessages((m) => m ?? []);
        setError(e instanceof Error ? e.message : String(e));
      });
    }, [loadPlans]),
  );

  async function send(body = text) {
    const message = body.trim();
    if (!message || sending) return;
    setSending(true);
    setError(null);
    setText('');
    const mine: CoachChatMessage = { id: `local-${Date.now()}`, role: 'user', content: message, changes: [], created_at: new Date().toISOString() };
    setMessages((m) => [...(m ?? []), mine]);
    try {
      const { reply } = await askCoach(message, today());
      setMessages((m) => [...(m ?? []), reply]);
      if (reply.changes?.length) loadPlans();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  const start = () => {
    const draft = plans.draft;
    if (!draft || starting) return;
    const go = async () => {
      setStarting(true);
      setError(null);
      try {
        const { reply } = await startDraftPlan(today());
        setMessages((m) => [...(m ?? []), reply]);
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

  const more = () =>
    showMenu(
      [
        { label: 'See the plan', onPress: () => router.push('/training-plan') },
        ...(plans.draft ? [{ label: 'Review the draft', onPress: () => router.push({ pathname: '/training-plan', params: { draft: '1' } }) }] : []),
        {
          label: 'Clear the conversation',
          destructive: true,
          onPress: () =>
            Alert.alert('Clear the conversation?', plans.draft ? 'Your plan and the draft stay as they are.' : 'Your plan stays as it is.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Clear',
                style: 'destructive',
                onPress: () => clearCoachChat().then(() => setMessages([]), (e) => setError(e instanceof Error ? e.message : String(e))),
              },
            ]),
        },
      ],
      'Coach',
    );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          title: 'Coach',
          headerRight: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={more} hitSlop={10}>
              <Icon name="more" size={22} color={c.text} />
            </Pressable>
          ),
        }}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={100}>
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: Spacing.lg, gap: Spacing.md, flexGrow: 1, justifyContent: 'flex-end' }}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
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
            messages.map((m) => <Bubble key={m.id} message={m} />)
          )}
          {sending ? (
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
            paddingBottom: Math.max(insets.bottom, Spacing.sm),
            borderTopWidth: 1,
            borderTopColor: c.line,
            backgroundColor: c.bg,
            gap: 6,
          }}>
          <ErrorText message={error} />
          {plans.draft ? <DraftBar plan={plans.draft} onStart={start} starting={starting} disabled={sending} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Message your coach…"
              placeholderTextColor={c.text3}
              selectionColor={c.accentLine}
              multiline
              maxLength={4000}
              accessibilityLabel="Message your coach"
              style={{
                flex: 1,
                minHeight: 44,
                maxHeight: 140,
                borderRadius: 22,
                backgroundColor: c.raised,
                color: c.text,
                paddingHorizontal: 16,
                paddingTop: 11,
                paddingBottom: 11,
                fontSize: 16,
              }}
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
      </KeyboardAvoidingView>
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

function Bubble({ message: m }: { message: CoachChatMessage }) {
  const c = useTheme();
  const mine = m.role === 'user';
  const draft = touchesDraft(m.changes);
  const color = mine ? c.onAccent : c.text;
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: mine ? '84%' : '94%', gap: 6 }}>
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
              <Text style={{ color, fontSize: 16, lineHeight: 22, flex: 1 }}>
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
