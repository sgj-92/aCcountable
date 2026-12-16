import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DayType } from '@/lib/day-types';
import { programDayFor, type Program } from '@/lib/program-logic';

/**
 * The Plan tab's way into your Program (the weeks you're following, a day type each day): what it
 * says for the chosen day, or an invitation to set one up.
 */
export function ProgramRow({ program, date, dayTypes }: { program: Program | null; date: string; dayTypes: DayType[] }) {
  const c = useTheme();
  const pd = program ? programDayFor(program, date) : null;
  const names = pd ? pd.ids.map((id) => dayTypes.find((t) => t.id === id)?.name).filter(Boolean) : [];
  const title = program ? `Program · ${program.name}` : 'Program';
  const meta = !program
    ? 'The weeks you’re following, a day type each day'
    : !pd
      ? 'Not running on this day'
      : `Week ${pd.week} of ${program.weeks} · ${names.length ? names.join(' + ') : 'nothing set for this day'}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${meta}`}
      onPress={() => router.push('/program')}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        padding: Spacing.md,
        borderRadius: 18,
        backgroundColor: pressed ? c.pressed : c.surface,
      })}>
      <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="calendar" size={18} color={c.text2} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '600' }} numberOfLines={1}>
          {title}
        </T>
        <T variant="footnote" numberOfLines={2}>
          {program ? meta : `Set up ${meta.charAt(0).toLowerCase()}${meta.slice(1)}`}
        </T>
      </View>
      <Icon name="chevron-right" size={16} color={c.text3} strokeWidth={2.2} />
    </Pressable>
  );
}
