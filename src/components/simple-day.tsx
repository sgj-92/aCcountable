// The simple version of Today: a short daily check-in (how eating went, training or a rest day,
// a line about each) that the people you share with see, and are told about once a day.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';

import { ChecklistCard, useDayChecklist } from '@/components/coach-checklist';
import { DayNotesCard } from '@/components/day-notes';
import { MessagesCard, PeopleYouSeeCard } from '@/components/coach-card';
import { Button, Card, Chip, ErrorText, Field, Row, T } from '@/components/ui';
import { Overline } from '@/components/sheet';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { TrainingSession } from '@/lib/api';
import { EATING, getCheckin, saveCheckin, type DayCheckin, type Eating } from '@/lib/checkins';
import { getAccess } from '@/lib/coach';
import { setSimpleMode } from '@/lib/simple-mode';
import { sessionLabel } from '@/lib/targets';

const clock = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Who sees your check-ins (the people you share with), loaded when the screen is shown. */
function useSharedWith() {
  const [names, setNames] = useState<string[] | null>(null);
  useFocusEffect(
    useCallback(() => {
      getAccess()
        .then((a) => setNames(a.coaches.map((p) => p.name || p.email || 'Someone')))
        .catch(() => setNames((n) => n ?? []));
    }, []),
  );
  return names;
}

export function SimpleToday({
  userId,
  date,
  isToday,
  sessions,
  onChanged,
}: {
  userId: string;
  date: string;
  isToday: boolean;
  sessions: TrainingSession[];
  onChanged: () => void;
}) {
  const sharedWith = useSharedWith();
  const checklist = useDayChecklist(userId, date);
  return (
    <>
      {/* Keyed by day: each day's check-in starts from what was saved for it. */}
      <CheckinCard key={date} userId={userId} date={date} isToday={isToday} sessions={sessions} sharedWith={sharedWith} />
      <ChecklistCard lists={checklist.active} items={checklist.items} onToggle={checklist.toggle} isToday={isToday} canAdd />
      <DayNotesCard key={`notes-${date}`} userId={userId} date={date} />
      {isToday ? <MessagesCard show="all" /> : null}
      {isToday ? <PeopleYouSeeCard /> : null}
      <SwitchToFull userId={userId} onChanged={onChanged} />
    </>
  );
}

function CheckinCard({
  userId,
  date,
  isToday,
  sessions,
  sharedWith,
}: {
  userId: string;
  date: string;
  isToday: boolean;
  sessions: TrainingSession[];
  sharedWith: string[] | null;
}) {
  const c = useTheme();
  const [saved, setSaved] = useState<DayCheckin | null | undefined>(undefined);
  const [eating, setEating] = useState<Eating | null>(null);
  const [eatingNote, setEatingNote] = useState('');
  const [rest, setRest] = useState(false);
  const [trainingNote, setTrainingNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [told, setTold] = useState<number | null>(null);

  // What was saved for the day, once (the form then holds your edits).
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (loadedFor === date) return;
      getCheckin(date).then(
        (s) => {
          setLoadedFor(date);
          setSaved(s);
          if (s) {
            setEating(s.eating);
            setEatingNote(s.eating_note ?? '');
            setRest(s.rest);
            setTrainingNote(s.training_note ?? '');
          }
        },
        (e) => {
          setSaved(null);
          setError(e instanceof Error ? e.message : String(e));
        },
      );
    }, [date, loadedFor]),
  );

  const changed =
    !saved ||
    saved.eating !== eating ||
    (saved.eating_note ?? '') !== eatingNote.trim() ||
    saved.rest !== rest ||
    (saved.training_note ?? '') !== trainingNote.trim();
  const empty = eating == null && !eatingNote.trim() && !rest && !trainingNote.trim() && sessions.length === 0;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await saveCheckin(userId, date, { eating, eatingNote, rest, trainingNote });
      setSaved(r.checkin);
      setEatingNote(r.checkin.eating_note ?? '');
      setTrainingNote(r.checkin.training_note ?? '');
      setTold(r.told);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const eatColor = (e: Eating) => (e === 'on' ? c.good : e === 'mostly' ? c.warn : c.alert);
  const who = sharedWith == null ? null : sharedWith.length === 0 ? null : sharedWith.length <= 2 ? sharedWith.join(' and ') : `${sharedWith.length} people`;

  return (
    <>
      <Card style={{ gap: Spacing.md }}>
        <View style={{ gap: 2 }}>
          <T variant="headline">{isToday ? 'Today’s check-in' : 'Check-in'}</T>
          <T variant="footnote">
            {who
              ? `A quick note on how the day went. ${who} see${sharedWith!.length === 1 ? 's' : ''} it.`
              : 'A quick note on how the day went.'}
          </T>
        </View>

        <View style={{ gap: Spacing.sm }}>
          <Overline>Eating</Overline>
          <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
            {(Object.keys(EATING) as Eating[]).map((e) => (
              <Chip key={e} label={EATING[e]} active={eating === e} color={eatColor(e)} onPress={() => setEating(eating === e ? null : e)} />
            ))}
          </Row>
          <Field
            label="What you ate (optional)"
            placeholder="e.g. Oats, chicken wrap, steak and veg"
            value={eatingNote}
            onChangeText={setEatingNote}
            multiline
            maxLength={500}
          />
        </View>

        <View style={{ gap: Spacing.sm }}>
          <Overline color={c.training}>Training</Overline>
          {sessions.map((s) => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityHint="Edit this session"
              onPress={() => router.push({ pathname: '/training', params: { date, id: s.id } })}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
              <T style={{ fontWeight: '600' }}>
                {sessionLabel(s)} · {s.missed ? 'didn’t happen' : `${s.actual_duration_min ?? s.duration_min}′`}
              </T>
            </Pressable>
          ))}
          <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
            <Chip kind="add" label="Log training" onPress={() => router.push({ pathname: '/training', params: { date } })} />
            {sessions.length ? null : <Chip label="Rest day" active={rest} onPress={() => setRest(!rest)} />}
          </Row>
          <Field
            label="Notes (optional)"
            placeholder="e.g. Upper body, felt strong"
            value={trainingNote}
            onChangeText={setTrainingNote}
            multiline
            maxLength={500}
          />
        </View>

        <ErrorText message={error} />
        <Button
          title={busy ? 'Saving…' : saved ? 'Update check-in' : 'Share check-in'}
          disabled={busy || saved === undefined || !changed || empty}
          onPress={submit}
        />
        {saved ? (
          <T variant="footnote" style={{ textAlign: 'center' }}>
            {told != null && told > 0
              ? `Shared · ${told === 1 ? 'they’ve' : `${told} people have`} been told`
              : `Shared at ${clock(saved.updated_at)}`}
          </T>
        ) : null}
      </Card>

      {sharedWith != null && sharedWith.length === 0 ? (
        <Card style={{ gap: Spacing.sm }}>
          <T style={{ fontWeight: '600' }}>No one sees your check-ins yet</T>
          <T variant="footnote">Share with your coach or a friend and they’ll see each day’s check-in, and get a notification when you post it.</T>
          <Button title="Share with someone" variant="secondary" size="S" onPress={() => router.push('/invite')} style={{ alignSelf: 'flex-start' }} />
        </Card>
      ) : null}
    </>
  );
}

function SwitchToFull({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const go = async () => {
    try {
      await setSimpleMode(userId, false);
      onChanged();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Couldn’t switch', msg);
    }
  };
  const ask = () => {
    const text = 'Calories, macros, meals, plans and the week. Your check-ins stay as they are.';
    if (Platform.OS === 'web') {
      if (window.confirm(`Use the full app?\n\n${text}`)) go();
    } else {
      Alert.alert('Use the full app?', text, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Use the full app', onPress: go },
      ]);
    }
  };
  return (
    <Button title="Simple version · Use the full app" variant="ghost" size="S" onPress={ask} style={{ alignSelf: 'center', marginTop: Spacing.lg }} />
  );
}
