import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { StatusPill } from '@/components/tiles';
import { T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import { ACTIVITY_LABELS } from '@/lib/nutrition';
import { sessionState, STATE_LABEL, type PlanSession } from '@/lib/training-plan-logic';

const MAX_SHOWN = 10;

export const stateTone = (state: ReturnType<typeof sessionState>) =>
  state === 'done' || state === 'swapped' ? ('good' as const) : state === 'today' ? ('training' as const) : state === 'missed' ? ('info' as const) : ('plain' as const);

/**
 * A planned session: what it is, how long, and how it went. Opens the session. `detailed` also
 * shows its focus and exercises, so a week can be read without opening each one.
 */
export function SessionRow({ session: s, draft, detailed }: { session: PlanSession; draft?: boolean; detailed?: boolean }) {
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
        alignItems: detailed ? 'flex-start' : 'center',
        gap: Spacing.md,
        padding: Spacing.lg,
        borderRadius: 18,
        backgroundColor: pressed ? c.pressed : c.surface,
      })}>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '600' }} numberOfLines={2}>
          {s.title}
        </T>
        <T variant="footnote" numberOfLines={detailed ? 2 : 1}>
          {ACTIVITY_LABELS[s.activity]} · {s.duration_min} min · {s.intensity}
          {s.exercises.length && !detailed ? ` · ${s.exercises.length} exercise${s.exercises.length === 1 ? '' : 's'}` : ''}
        </T>
        {detailed && s.focus ? (
          <T variant="footnote" color={c.text} style={{ marginTop: 4 }}>
            {s.focus}
          </T>
        ) : null}
        {detailed && s.exercises.length ? (
          <View style={{ gap: 3, marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.line }}>
            {s.exercises.slice(0, MAX_SHOWN).map((e, i) => (
              <T key={i} variant="footnote">
                <T variant="footnote" color={c.text} style={{ fontWeight: '600' }}>
                  {e.name}
                </T>
                {e.detail ? ` · ${e.detail}` : ''}
              </T>
            ))}
            {s.exercises.length > MAX_SHOWN ? <T variant="footnote">+ {s.exercises.length - MAX_SHOWN} more</T> : null}
          </View>
        ) : null}
      </View>
      {draft ? null : <StatusPill label={label} tone={stateTone(state)} />}
    </Pressable>
  );
}
