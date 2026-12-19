import { useEffect, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Button, Row, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { listClosedDays, listDiaryDays, listLoggedDates } from '@/lib/api';
import { addDays, parseISODate, today as todayISO, toISODate } from '@/lib/dates';
import { motion } from '@/lib/motion';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 'YYYY-MM-01' of the month containing `date`, moved by `by` months. */
function monthOf(date: string, by = 0): string {
  const d = parseISODate(date);
  return toISODate(new Date(d.getFullYear(), d.getMonth() + by, 1));
}

/** The month's grid, Monday first: 5 or 6 weeks of dates, with days outside the month as null. */
export function monthGrid(month: string): (string | null)[][] {
  const first = parseISODate(month);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => addDays(month, i))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

interface Marks {
  logged: Set<string>;
  closed: Set<string>;
  diary: Set<string>;
}

/**
 * A month calendar to jump to a day. Dots: closed (green), logged but still open
 * (blue), diary only (grey). Days after `max` can't be picked.
 */
export function CalendarSheet({
  visible,
  value,
  onPick,
  onClose,
  max,
}: {
  visible: boolean;
  value: string;
  onPick: (date: string) => void;
  onClose: () => void;
  max?: string;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const today = todayISO();
  const [month, setMonth] = useState(() => monthOf(value));
  const [shownFor, setShownFor] = useState(value);
  const [marks, setMarks] = useState<{ month: string; marks: Marks } | null>(null);
  // Open on the month of the day being viewed.
  if (visible && shownFor !== value) {
    setShownFor(value);
    setMonth(monthOf(value));
  }

  useEffect(() => {
    if (!visible) return;
    let live = true;
    const end = addDays(monthOf(month, 1), -1);
    Promise.all([listLoggedDates(month, end), listClosedDays(month, end), listDiaryDays(month, end)])
      .then(([logged, closed, diary]) => {
        if (live) setMarks({ month, marks: { logged: new Set(logged), closed: new Set(closed), diary: new Set(diary) } });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [visible, month]);

  const m = marks?.month === month ? marks.marks : null;
  const d = parseISODate(month);
  const canNext = !max || monthOf(month, 1) <= max;

  const pick = (date: string) => {
    onPick(date);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View entering={motion(FadeIn.duration(160))} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ flex: 1 }} />
        <Animated.View
          entering={motion(SlideInDown.duration(240))}
          style={{
            backgroundColor: c.surface,
            borderTopLeftRadius: Radius.hero,
            borderTopRightRadius: Radius.hero,
            paddingHorizontal: Spacing.lg,
            paddingTop: Spacing.lg,
            paddingBottom: insets.bottom + Spacing.lg,
            gap: Spacing.md,
            width: '100%',
            maxWidth: 560,
            alignSelf: 'center',
          }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setMonth(monthOf(month, -1))} hitSlop={8} style={arrow(c.raised)}>
              <Icon name="chevron-left" size={20} color={c.text} strokeWidth={2.3} />
            </Pressable>
            <T variant="headline">
              {MONTHS[d.getMonth()]} {d.getFullYear()}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next month"
              accessibilityState={{ disabled: !canNext }}
              disabled={!canNext}
              onPress={() => setMonth(monthOf(month, 1))}
              hitSlop={8}
              style={[arrow(c.raised), { opacity: canNext ? 1 : 0.35 }]}>
              <Icon name="chevron-right" size={20} color={c.text} strokeWidth={2.3} />
            </Pressable>
          </Row>

          <View style={{ gap: 2 }}>
            <Row style={{ gap: 0 }}>
              {WEEKDAYS.map((w, i) => (
                <T key={i} variant="caption" color={c.text3} style={{ flex: 1, textAlign: 'center' }}>
                  {w}
                </T>
              ))}
            </Row>
            {monthGrid(month).map((week, wi) => (
              <Row key={wi} style={{ gap: 0 }}>
                {week.map((date, i) => {
                  if (!date) return <View key={i} style={{ flex: 1, height: 46 }} />;
                  const selected = date === value;
                  const isToday = date === today;
                  const disabled = !!max && date > max;
                  const dot = !m
                    ? null
                    : m.closed.has(date)
                      ? c.good
                      : m.diary.has(date)
                        ? c.text3
                        : m.logged.has(date)
                          ? c.accentText
                          : null;
                  return (
                    <Pressable
                      key={i}
                      accessibilityRole="button"
                      accessibilityLabel={`${parseISODate(date).toDateString()}${m?.closed.has(date) ? ', closed' : m?.diary.has(date) ? ', diary only' : m?.logged.has(date) ? ', logged' : ''}`}
                      accessibilityState={{ selected, disabled }}
                      disabled={disabled}
                      onPress={() => pick(date)}
                      style={{ flex: 1, height: 46, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 }}>
                      {({ pressed }) => (
                        <>
                          <View
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 18,
                              alignItems: 'center',
                              justifyContent: 'center',
                              backgroundColor: selected ? c.accent : pressed ? c.pressed : 'transparent',
                              borderWidth: isToday && !selected ? 1.5 : 0,
                              borderColor: c.accentLine,
                            }}>
                            <T
                              style={{ fontSize: 16, fontWeight: selected || isToday ? '700' : '500', fontVariant: ['tabular-nums'] }}
                              color={selected ? c.onAccent : isToday ? c.accentText : c.text}>
                              {parseISODate(date).getDate()}
                            </T>
                          </View>
                          <View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 1, backgroundColor: dot ?? 'transparent' }} />
                        </>
                      )}
                    </Pressable>
                  );
                })}
              </Row>
            ))}
          </View>

          <Row gap={Spacing.lg} style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
            <Legend color={c.good} label="Closed" />
            <Legend color={c.accentText} label="Logged, still open" />
            <Legend color={c.text3} label="Diary only" />
          </Row>
          <Row gap={Spacing.sm}>
            <Button title="Today" variant="secondary" onPress={() => pick(today)} style={{ flex: 1 }} />
            <Button title="Yesterday" variant="secondary" onPress={() => pick(addDays(today, -1))} style={{ flex: 1 }} />
          </Row>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const arrow = (bg: string) => ({ width: 40, height: 40, borderRadius: 20, backgroundColor: bg, alignItems: 'center' as const, justifyContent: 'center' as const });

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Row gap={6} style={{ alignItems: 'center' }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
      <T variant="footnote">{label}</T>
    </Row>
  );
}
