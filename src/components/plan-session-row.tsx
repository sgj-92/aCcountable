import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { StatusPill } from '@/components/tiles';
import { T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import { ACTIVITY_LABELS } from '@/lib/nutrition';
import { sessionState, STATE_LABEL, type PlanSession } from '@/lib/training-plan-logic';

export const stateTone = (state: ReturnType<typeof sessionState>) =>
  state === 'done' || state === 'swapped' ? ('good' as const) : state === 'today' ? ('training' as const) : state === 'missed' ? ('info' as const) : ('plain' as const);

/** A planned session: what it is, how long, and how it went. Opens the session. */
export function SessionRow({ session: s, draft }: { session: PlanSession; draft?: boolean }) {
  const c = useTheme();
  const state = sessionState(s, today());
  const label = draft ? 'Draft' : STATE_LABEL[state];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${s.title}, ${s.duration_min} minutes, ${label}`}
      onPress={() => router.push({ pathname: '/plan-session', params: { id: s.id, ...(draft ? { draft: '1' } : {}) } })}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        padding: Spacing.lg,
        borderRadius: 18,
        backgroundColor: pressed ? c.pressed : c.surface,
      })}>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '600' }} numberOfLines={2}>
          {s.title}
        </T>
        <T variant="footnote" numberOfLines={1}>
          {ACTIVITY_LABELS[s.activity]} · {s.duration_min} min · {s.intensity}
          {s.exercises.length ? ` · ${s.exercises.length} exercise${s.exercises.length === 1 ? '' : 's'}` : ''}
        </T>
      </View>
      {draft ? null : <StatusPill label={label} tone={stateTone(state)} />}
    </Pressable>
  );
}
