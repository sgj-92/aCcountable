// Day notes on Today: jot anything down for later. Saved as you type (a moment after you stop)
// and when you leave the field; private to you.
import { useCallback, useEffect, useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { Card, Row, T } from '@/components/ui';
import { Overline } from '@/components/sheet';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getDayNote, saveDayNote } from '@/lib/private-notes';

type Status = 'loading' | 'idle' | 'saving' | 'saved' | 'error';

/** Keyed by day by the caller, so each day starts from its own note. */
export function DayNotesCard({ userId, date }: { userId: string; date: string }) {
  const c = useTheme();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<Status>('loading');
  const [focused, setFocused] = useState(false);
  // What's saved, what's waiting to be, and the timer that saves it.
  const savedRef = useRef('');
  const pendingRef = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const body = pendingRef.current;
    if (body == null || body === savedRef.current) return;
    pendingRef.current = null;
    setStatus('saving');
    saveDayNote(userId, date, body).then(
      () => {
        savedRef.current = body;
        setStatus('saved');
      },
      () => {
        pendingRef.current = body;
        setStatus('error');
      },
    );
  }, [userId, date]);

  // Load once per showing, unless you're mid-edit.
  useFocusEffect(
    useCallback(() => {
      if (pendingRef.current != null) return;
      getDayNote(date).then(
        (b) => {
          if (pendingRef.current != null) return;
          savedRef.current = b;
          setText(b);
          setStatus('idle');
        },
        () => setStatus('idle'),
      );
    }, [date]),
  );
  // Save anything left when leaving the day or the screen.
  useEffect(() => flush, [flush]);

  const onChange = (v: string) => {
    setText(v);
    pendingRef.current = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 900);
  };

  const label =
    status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : status === 'error' ? 'Couldn’t save · will retry' : 'Only you see these';

  return (
    <Card style={{ gap: Spacing.sm }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Overline>Day notes</Overline>
        <T variant="footnote" color={status === 'error' ? c.alert : c.text3}>
          {label}
        </T>
      </Row>
      <View
        style={{
          borderRadius: Radius.md,
          backgroundColor: c.raised,
          borderWidth: 2,
          borderColor: focused ? c.accentLine : 'transparent',
        }}>
        <TextInput
          accessibilityLabel="Day notes"
          value={text}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            flush();
          }}
          editable={status !== 'loading'}
          multiline
          maxLength={5000}
          placeholder="Jot anything down for later…"
          placeholderTextColor={c.text3}
          style={{
            minHeight: 88,
            padding: Spacing.md,
            color: c.text,
            fontSize: 16,
            lineHeight: 22,
            textAlignVertical: 'top',
          }}
        />
      </View>
    </Card>
  );
}
