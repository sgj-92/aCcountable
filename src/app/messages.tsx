import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { MessageInput } from '@/components/message-input';
import { ErrorText, Loading, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { useTheme } from '@/hooks/use-theme';
import { formatDay } from '@/lib/dates';
import { setOpenConversation } from '@/lib/push';
import { useNicknames } from '@/lib/nicknames';
import {
  contextLabel,
  fromMe,
  listConversation,
  markConversationRead,
  onNewMessage,
  sendMessage,
  type CoachMessage,
  type MessageContext,
} from '@/lib/messages';

const time = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * A conversation with one of your people. Opened from something in their diary (`ctx`, with
 * `about` = whose diary it is: that meal, food, session, weight or day), a notification, or a list.
 */
export default function MessagesScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { ref: keyboardRef, inset: keyboardInset } = useKeyboardInset();
  const params = useLocalSearchParams<{ other: string; name?: string; ctx?: string; about?: string }>();
  const me = useAuth().session?.user.id ?? '';
  const other = params.other;
  // Your own name for them, if you've given them one (a notification brings their own).
  const nick = useNicknames();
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

  // While it's open, messages here don't also pop up as notifications.
  useEffect(() => {
    setOpenConversation(other ?? null);
    return () => setOpenConversation(null);
  }, [other]);

  useEffect(() => {
    if (!me || !other) return;
    let live = true;
    listConversation(me, other)
      .then((m) => {
        if (!live) return;
        setMessages(m);
        markConversationRead(me, other).catch(() => {});
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    const stop = onNewMessage(me, other, (m: CoachMessage) => {
      setMessages((all) => (all && !all.some((x) => x.id === m.id) ? [...all, m] : all));
      if (!fromMe(m, me)) markConversationRead(me, other).catch(() => {});
    });
    return () => {
      live = false;
      stop();
    };
  }, [me, other]);

  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const m = await sendMessage(me, other, text, context, context ? params.about : undefined);
      setMessages((all) => (all && !all.some((x) => x.id === m.id) ? [...all, m] : all));
      setText('');
      setContext(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  // A message's tag opens the day it's about, in your diary or theirs.
  const openContext = (m: CoachMessage) => {
    if (!m.context) return;
    if (m.owner_id === me) router.navigate({ pathname: '/', params: { date: m.context.date } });
    else router.push({ pathname: '/client', params: { id: m.owner_id, name: params.name ?? '', date: m.context.date } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: nick(other) || params.name || 'Messages' }} />
      <View ref={keyboardRef} style={{ flex: 1, paddingBottom: keyboardInset }}>
        <ScrollView
          // Clears the header, which the screen is laid out under from iOS 26 (the composer is
          // below this scroll view, so there's nothing to inset at the bottom).
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustContentInsets={false}
          keyboardDismissMode="interactive"
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: Spacing.lg, gap: Spacing.sm, flexGrow: 1, justifyContent: 'flex-end' }}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
          onLayout={() => scroll.current?.scrollToEnd({ animated: false })}
          keyboardShouldPersistTaps="handled">
          {!messages ? (
            error ? <ErrorText message={error} /> : <Loading />
          ) : messages.length === 0 ? (
            <T variant="footnote" style={{ textAlign: 'center', paddingVertical: Spacing.xl }}>
              Say something encouraging, ask a question, or tap a meal, food, session or weight in their diary to message
              about it.
            </T>
          ) : (
            messages.map((m) => {
              const mine = fromMe(m, me);
              return (
                <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '84%', gap: 3 }}>
                  {m.context ? (
                    <Pressable
                      accessibilityRole="link"
                      onPress={() => openContext(m)}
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
            paddingBottom: keyboardInset > 0 ? Spacing.sm : Math.max(insets.bottom, Spacing.sm),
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
            <MessageInput
              value={text}
              onChangeText={setText}
              placeholder="Message…"
              maxLength={2000}
              maxHeight={120}
              accessibilityLabel="Message"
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
      </View>
    </View>
  );
}
