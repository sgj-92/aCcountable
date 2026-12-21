import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { dayLabel } from '@/components/day-field';
import { Icon } from '@/components/icon';
import { Button, Card, fmt, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, today as todayISO } from '@/lib/dates';
import { openDays } from '@/lib/program-logic';
import { motion } from '@/lib/motion';

/**
 * The end of the day: close it when you've finished logging (the numbers are final and you
 * won't be reminded), and Diary only for a day you didn't track properly.
 */
export function DayStatusCard({
  date,
  closed,
  diary,
  eaten,
  target,
  logged,
  onClosed,
  onDiary,
}: {
  date: string;
  closed: boolean;
  diary: boolean;
  eaten: number;
  target: number;
  logged: boolean;
  onClosed: (closed: boolean) => void;
  onDiary: (diary: boolean) => void;
}) {
  const c = useTheme();
  const future = date > todayISO();
  const summary = diary
    ? 'Diary only, so it isn’t counted.'
    : logged
      ? `${fmt(eaten)} of ${fmt(target)} kcal.`
      : 'Nothing logged.';
  return (
    <Card style={{ gap: Spacing.md, paddingVertical: 14 }}>
      {future ? null : closed ? (
        <Animated.View entering={motion(FadeIn.duration(200))}>
          <Row gap={Spacing.md} style={{ alignItems: 'center' }}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.goodBg, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="check" size={18} color={c.good} strokeWidth={2.6} />
            </View>
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '600' }}>Day closed</T>
              <T variant="footnote">{summary}</T>
            </View>
            <Button title="Reopen" variant="ghost" size="S" onPress={() => onClosed(false)} />
          </Row>
        </Animated.View>
      ) : (
        <Animated.View entering={motion(FadeIn.duration(200))} style={{ gap: Spacing.sm }}>
          <View>
            <T style={{ fontWeight: '600' }}>Finished logging {date === todayISO() ? 'today' : 'this day'}?</T>
            <T variant="footnote">
              {summary} Close the day so its numbers are final
              {date === todayISO() ? ' and you won’t be reminded tomorrow' : ''}.
            </T>
          </View>
          <Button title="Close the day" icon="✓" onPress={() => onClosed(true)} />
        </Animated.View>
      )}
      <View style={{ gap: 2, ...(future ? {} : { borderTopWidth: 1, borderTopColor: c.line, paddingTop: Spacing.md }) }}>
        <Row style={{ justifyContent: 'space-between', minHeight: 36 }}>
          <T style={{ fontWeight: '600' }}>Diary only</T>
          <Switch
            value={diary}
            onValueChange={onDiary}
            trackColor={{ true: c.switchOn, false: c.track }}
            thumbColor="#FFFFFF"
            accessibilityLabel="Diary only for this day"
          />
        </Row>
        <T variant="footnote">
          {diary
            ? 'Log food for the record, with or without calories. This day is left out of your week balance and burn estimate.'
            : 'Not tracking properly? Turn this on and the day won’t skew your week or your burn estimate.'}
        </T>
      </View>
    </Card>
  );
}

const DISMISSED = 'open-day-dismissed';
const SINCE = 'open-day-since';

/** Days you've waved away, and the first day reminders cover (set the first time, so old days aren't nagged about). */
function useReminderState(): { dismissed: Set<string>; since: string | null; dismiss: (d: string) => void } {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([AsyncStorage.getItem(DISMISSED), AsyncStorage.getItem(SINCE)])
      .then(([d, s]) => {
        setDismissed(new Set(d ? (JSON.parse(d) as string[]) : []));
        const first = s ?? addDays(todayISO(), -1);
        if (!s) AsyncStorage.setItem(SINCE, first).catch(() => {});
        setSince(first);
      })
      .catch(() => setSince(addDays(todayISO(), -1)));
  }, []);
  const dismiss = (d: string) =>
    setDismissed((old) => {
      const next = new Set(old).add(d);
      // Only the last few weeks matter.
      const keep = [...next].filter((x) => x >= addDays(todayISO(), -30));
      AsyncStorage.setItem(DISMISSED, JSON.stringify(keep)).catch(() => {});
      return next;
    });
  return { dismissed, since, dismiss };
}

/**
 * On Today: the latest earlier day you haven't finished. Logged something (or diary only)? Review
 * and close it. Nothing logged? Fill it in, or mark it Diary only and fill it in from there.
 */
export function OpenDayNudge({
  closed,
  diary,
  loggedKcal,
  firstLogged,
  onOpen,
  onClose,
  onDiaryOnly,
  onWriteNote,
}: {
  closed: ReadonlySet<string>;
  diary: ReadonlySet<string>;
  /** kcal logged per date (dates with nothing logged are missing). */
  loggedKcal: ReadonlyMap<string, number>;
  /** Earliest day with food logged in what's loaded: nothing before it is nagged about. */
  firstLogged: string | null;
  onOpen: (date: string) => void;
  onClose: (date: string) => Promise<void>;
  onDiaryOnly: (date: string) => Promise<void>;
  /** Mark it Diary only and write down what you remember, as a note. */
  onWriteNote: (date: string) => Promise<void>;
}) {
  const c = useTheme();
  const { dismissed, since, dismiss } = useReminderState();
  const [busy, setBusy] = useState(false);
  if (!since || !firstLogged) return null;
  const { latest, others } = openDays({
    today: todayISO(),
    closed,
    dismissed,
    since: since > firstLogged ? since : firstLogged,
  });
  if (!latest) return null;
  const kcal = loggedKcal.get(latest);
  const isDiary = diary.has(latest);
  // Something to review: food logged, or already marked diary only.
  const started = kcal != null || isDiary;
  const label = dayLabel(latest);
  // Skipping stops the reminders for that day; first a word that a rough note still counts for something.
  const skip = () =>
    Alert.alert(
      `Skip ${label}?`,
      'It won’t be logged or counted, and you won’t be reminded about it again.\n\nRather keep a rough record? Mark it Diary only and jot down what you remember: no calories needed.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Jot down what I remember', onPress: () => onWriteNote(latest) },
        { text: 'Skip it', style: 'destructive', onPress: () => dismiss(latest) },
      ],
    );
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Animated.View key={latest} entering={motion(FadeIn.duration(220))} exiting={motion(FadeOut.duration(160))}>
      <Card style={{ gap: Spacing.sm, borderWidth: 1, borderColor: c.accentLine }}>
        <Row gap={Spacing.md} style={{ alignItems: 'flex-start' }}>
          <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.accentBg, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar" size={17} color={c.accentText} strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T style={{ fontWeight: '700' }}>{label} isn’t closed</T>
            <T variant="footnote">
              {isDiary
                ? `Diary only${kcal != null ? `, ${fmt(kcal)} kcal logged` : ''}. Add anything you missed, then close it.`
                : kcal != null
                  ? `${fmt(kcal)} kcal logged. Add anything you missed, then close it.`
                  : 'Nothing logged. Fill it in, or mark it Diary only and fill in what you remember.'}
              {others ? ` ${others} earlier day${others === 1 ? ' is' : 's are'} open too.` : ''}
            </T>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Not now for ${label}`} hitSlop={10} onPress={() => dismiss(latest)}>
            <Icon name="close" size={18} color={c.text3} />
          </Pressable>
        </Row>
        <Row gap={Spacing.sm}>
          <Button title={started ? 'Review' : 'Fill it in'} variant="secondary" size="S" onPress={() => onOpen(latest)} style={{ flex: 1 }} />
          {started ? (
            <Button title="Close it" size="S" loading={busy} onPress={run(() => onClose(latest))} style={{ flex: 1 }} />
          ) : (
            <Button title="Diary only" size="S" loading={busy} onPress={run(() => onDiaryOnly(latest))} style={{ flex: 1 }} />
          )}
        </Row>
        {started ? null : (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={skip} style={{ alignSelf: 'center', paddingVertical: 2 }}>
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
              Skip this day
            </T>
          </Pressable>
        )}
      </Card>
    </Animated.View>
  );
}
