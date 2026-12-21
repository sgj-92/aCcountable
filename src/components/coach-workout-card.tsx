import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { DemoButton } from '@/components/demo-button';
import { Button, ErrorText, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, today } from '@/lib/dates';
import { ACTIVITY_LABELS } from '@/lib/nutrition';
import { addCoachWorkout, workoutsFor, type CoachWorkout } from '@/lib/workouts';

/** A workout the coach suggested, under its reply: what's in it, and a button to add it to your training log. */
export function CoachWorkoutCard({ chatId, workout: w }: { chatId: string; workout: CoachWorkout }) {
  const c = useTheme();
  // The workout in your log made from this suggestion: undefined while checking, null if not added.
  const [added, setAdded] = useState<{ id: string; status: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    workoutsFor('coach_chat_id', [chatId]).then(
      ([found]) => live && setAdded(found ? { id: found.id, status: found.status } : null),
      () => live && setAdded(null),
    );
    return () => {
      live = false;
    };
  }, [chatId]);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const id = await addCoachWorkout(chatId, w, today());
      setAdded({ id, status: 'planned' });
      router.push({ pathname: '/workout', params: { id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const meta = [ACTIVITY_LABELS[w.activity] ?? w.activity, `${w.duration_min} min`, w.intensity, w.date > today() ? formatDay(w.date) : null].filter(Boolean).join(' · ');
  return (
    <View style={{ gap: Spacing.sm, padding: 12, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: added ? c.line : c.accentLine }}>
      <T variant="footnote" style={{ fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' }}>
        Suggested workout
      </T>
      <View style={{ gap: 2 }}>
        <T style={{ fontWeight: '700' }}>{w.title}</T>
        <T variant="footnote">{meta}</T>
        {w.focus ? <T variant="footnote">{w.focus}</T> : null}
      </View>
      <View style={{ gap: 6 }}>
        {w.exercises.map((e, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
            <View style={{ flexShrink: 1, flexGrow: 1 }}>
              <T variant="footnote" color={c.text} style={{ fontWeight: '600' }}>
                {e.name}
              </T>
              {e.detail ? <T variant="caption">{e.detail}</T> : null}
            </View>
            <DemoButton name={e.name} size={22} />
          </View>
        ))}
      </View>
      <ErrorText message={error} />
      {added === undefined ? null : added ? (
        <Button
          title={added.status === 'done' ? 'See it in your training log' : added.status === 'active' ? 'Carry on with the workout' : 'Open in your training log'}
          size="S"
          variant="secondary"
          onPress={() => router.push({ pathname: '/workout', params: { id: added.id } })}
        />
      ) : (
        <Button title="Add to my training log" icon="+" size="S" loading={busy} onPress={add} />
      )}
    </View>
  );
}
