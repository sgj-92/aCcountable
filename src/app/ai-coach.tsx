import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { ErrorText, Loading, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import { askCoach, clearCoachChat, listCoachChat, type CoachChatMessage } from '@/lib/training-plan';
import { coachBlocks } from '@/lib/training-plan-logic';

const STARTERS = [
  'Build me a 12-week plan to lose weight and get better at padel',
  'I missed today’s session',
  'I played padel instead of my planned session',
  'I’m tired and sore this week, can we ease off?',
];

/**
 * The AI training coach: plan your training for a set number of weeks with it, then tell it when
 * things change and it adjusts the plan. Opened with `prefill` to start a message ("I missed…").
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

  useEffect(() => {
    listCoachChat().then(setMessages, (e) => {
      setMessages([]);
      setError(e instanceof Error ? e.message : String(e));
    });
  }, []);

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
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  const more = () =>
    showMenu(
      [
        { label: 'See the plan', onPress: () => router.push('/training-plan') },
        {
          label: 'Clear the conversation',
          destructive: true,
          onPress: () =>
            Alert.alert('Clear the conversation?', 'Your plan stays as it is.', [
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
                  Tell it what you’re aiming for and what you enjoy. It plans your training for the next 8, 10 or 12 weeks,
                  lays it out day by day, and changes it with you when you miss a day or do something else.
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
              <T variant="footnote">Thinking it through… a new plan can take a minute.</T>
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

function Bubble({ message: m }: { message: CoachChatMessage }) {
  const c = useTheme();
  const mine = m.role === 'user';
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
          accessibilityHint="Opens your training plan"
          onPress={() => router.push('/training-plan')}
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
            See the plan ›
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}
