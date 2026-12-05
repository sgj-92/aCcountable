import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ErrorText, Loading, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDay } from '@/lib/dates';
import {
  contextLabel,
  listThread,
  markThreadRead,
  onNewMessage,
  sendMessage,
  type CoachMessage,
  type MessageContext,
  type Role,
} from '@/lib/messages';

const time = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * A conversation between a person and their coach. Opened by the coach from something in the
 * client's diary (`ctx`: that meal, food, session, weight or day), or from the coach card.
 */
export default function MessagesScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ owner: string; coach: string; role: Role; name?: string; ctx?: string }>();
  const thread = { ownerId: params.owner, coachId: params.coach };
  const me: Role = params.role === 'coach' ? 'coach' : 'client';
  const [messages, setMessages] = useState<CoachMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [context, setContext] = useState<MessageContext | null>(() => {
    try {
      return params.ctx ? (JSON.parse(params.ctx) as MessageContext) : null;
    } catch {
      return null;
    }
  });
  const [sending, setSending] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    let live = true;
    listThread(thread)
      .then((m) => {
        if (!live) return;
        setMessages(m);
        markThreadRead(thread, me).catch(() => {});
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    const stop = onNewMessage(thread, (m) => {
      setMessages((all) => (all && !all.some((x) => x.id === m.id) ? [...all, m] : all));
      if (m.sender !== me) markThreadRead(thread, me).catch(() => {});
    });
    return () => {
      live = false;
      stop();
    };
    // The thread is fixed for this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.owner, params.coach]);

  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const m = await sendMessage(thread, me, text, context);
      setMessages((all) => (all && !all.some((x) => x.id === m.id) ? [...all, m] : all));
      setText('');
      setContext(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  // The client can open the day a message is about.
  const openContext = (ctx: MessageContext) => {
    if (me === 'client') router.navigate({ pathname: '/', params: { date: ctx.date } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: params.name || (me === 'coach' ? 'Client' : 'Your coach') }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={100}>
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: Spacing.lg, gap: Spacing.sm, flexGrow: 1, justifyContent: 'flex-end' }}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
          keyboardShouldPersistTaps="handled">
          {!messages ? (
            error ? <ErrorText message={error} /> : <Loading />
          ) : messages.length === 0 ? (
            <T variant="footnote" style={{ textAlign: 'center', paddingVertical: Spacing.xl }}>
              {me === 'coach'
                ? 'Send a note about what you see. Tap a meal, food, session or their weight in the diary to message about it.'
                : 'Messages from your coach appear here.'}
            </T>
          ) : (
            messages.map((m) => {
              const mine = m.sender === me;
              return (
                <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '84%', gap: 3 }}>
                  {m.context ? (
                    <Pressable
                      accessibilityRole={me === 'client' ? 'link' : undefined}
                      onPress={() => openContext(m.context!)}
                      disabled={me !== 'client'}
                      style={{ alignSelf: mine ? 'flex-end' : 'flex-start' }}>
                      <T variant="caption" color={c.accentText} style={{ fontWeight: '600' }}>
                        {contextLabel(m.context, formatDay)}
                      </T>
                    </Pressable>
                  ) : null}
                  <View
                    style={{
                      backgroundColor: mine ? c.accent : c.surface,
                      borderRadius: 18,
                      borderBottomRightRadius: mine ? 6 : 18,
                      borderBottomLeftRadius: mine ? 18 : 6,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}>
                    <Text style={{ color: mine ? c.onAccent : c.text, fontSize: 16, lineHeight: 22 }}>{m.body}</Text>
                  </View>
                  <T variant="caption" style={{ fontWeight: '400', alignSelf: mine ? 'flex-end' : 'flex-start' }}>
                    {formatDay(m.created_at.slice(0, 10))} · {time(m.created_at)}
                    {mine && m.read_at ? ' · read' : ''}
                  </T>
                </View>
              );
            })
          )}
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
          {context ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T variant="caption" color={c.accentText} style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
                {contextLabel(context, formatDay)}
              </T>
              <Pressable accessibilityRole="button" accessibilityLabel="Don’t attach this" hitSlop={8} onPress={() => setContext(null)}>
                <Icon name="close" size={14} color={c.text3} />
              </Pressable>
            </View>
          ) : null}
          {messages && error ? <ErrorText message={error} /> : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={me === 'coach' ? 'Message…' : 'Reply…'}
              placeholderTextColor={c.text3}
              selectionColor={c.accentLine}
              multiline
              maxLength={2000}
              accessibilityLabel="Message"
              style={{
                flex: 1,
                minHeight: 44,
                maxHeight: 120,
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
              onPress={send}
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
