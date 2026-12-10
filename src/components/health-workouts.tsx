import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { StatusPill } from '@/components/tiles';
import { Card, fmt, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Profile } from '@/lib/api';
import { formatDay, today } from '@/lib/dates';
import type { DayWorkout } from '@/lib/health-sync-logic';
import { healthName, healthWorkoutsOn } from '@/lib/health-sync';

type Loaded = { key: string; rows: DayWorkout[] | null; failed?: boolean };

/**
 * Add / edit session: what Apple Health (Health Connect) recorded that day. Tapping a workout
 * fills the session with it: activity, start, minutes and the calories actually burned.
 * Workouts already logged as another session say so.
 */
export function HealthWorkouts({
  profile,
  date,
  editingId,
  usingId,
  onUse,
}: {
  profile: Profile | null;
  date: string;
  /** The session being edited: its own workout can still be picked. */
  editingId?: string;
  /** The workout the form was filled from. */
  usingId: string | null;
  onUse: (w: DayWorkout) => void;
}) {
  const c = useTheme();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${date}#${attempt}`;

  useEffect(() => {
    if (!profile || !healthName || date > today()) return;
    let live = true;
    healthWorkoutsOn(profile, date).then(
      (rows) => live && setLoaded({ key, rows }),
      () => live && setLoaded({ key, rows: [], failed: true }),
    );
    return () => {
      live = false;
    };
  }, [profile, date, key]);

  if (!healthName || date > today()) return null;
  const current = loaded?.key === key ? loaded : null;
  // Not linked: nothing to check against.
  if (current && current.rows === null) return null;

  return (
    <Card style={{ gap: Spacing.sm }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <T variant="headline">In {healthName}</T>
        {current ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setAttempt((n) => n + 1)}>
            <T style={{ color: c.accentText, fontWeight: '600' }}>Check again</T>
          </Pressable>
        ) : null}
      </Row>
      {!current ? (
        <T variant="footnote">Checking {healthName}…</T>
      ) : current.failed ? (
        <T variant="footnote">Couldn’t read {healthName}. Check again in a moment.</T>
      ) : current.rows!.length === 0 ? (
        <T variant="footnote">No workouts on {date === today() ? 'today' : formatDay(date)} yet.</T>
      ) : (
        <>
          {current.rows!.map((w) => {
            const elsewhere = !!w.loggedAs && w.loggedAs !== editingId;
            const using = usingId === w.healthId || (!!editingId && w.loggedAs === editingId && usingId == null);
            const detail = `${w.startedAt.slice(11, 16)} · ${w.durationMin} min${w.kcal != null ? ` · ${fmt(w.kcal)} kcal` : ''}`;
            return (
              <Pressable
                key={w.healthId}
                accessibilityRole="button"
                accessibilityLabel={`${w.activityName}, ${detail}${elsewhere ? ', already logged' : using ? ', in use' : ''}`}
                accessibilityHint={elsewhere ? undefined : 'Fills the session with this workout'}
                disabled={elsewhere}
                onPress={() => onUse(w)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: Spacing.md,
                  minHeight: 52,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 14,
                  backgroundColor: using ? c.trainingBg : c.raised,
                  opacity: pressed ? 0.7 : elsewhere ? 0.6 : 1,
                })}>
                <Icon name="stopwatch" size={18} color={c.training} strokeWidth={2.2} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>
                    {w.activityName}
                  </Text>
                  <Text numberOfLines={1} style={{ color: c.text2, fontSize: 13, fontVariant: ['tabular-nums'] }}>
                    {detail}
                  </Text>
                </View>
                {elsewhere ? (
                  <StatusPill label="Logged" tone="plain" />
                ) : using ? (
                  <StatusPill label="✓ Using" tone="good" />
                ) : (
                  <T style={{ color: c.accentText, fontWeight: '700' }}>Use</T>
                )}
              </Pressable>
            );
          })}
          <T variant="footnote">Tap one to fill in the session with what your watch recorded.</T>
        </>
      )}
    </Card>
  );
}
