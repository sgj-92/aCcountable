import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Chip, Row, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDay, today } from '@/lib/dates';

/** "Today", "Yesterday", "Tomorrow", or e.g. "Mon 7 Dec". */
export function dayLabel(date: string): string {
  const t = today();
  if (date === t) return 'Today';
  if (date === addDays(t, -1)) return 'Yesterday';
  if (date === addDays(t, 1)) return 'Tomorrow';
  return formatDay(date);
}

/** Which day something was eaten: ‹ day › with Yesterday and Today chips. `value` is 'YYYY-MM-DD'. */
export function DayField({
  value,
  onChange,
  label = 'Day eaten',
  chips = true,
  max,
  min,
}: {
  value: string;
  onChange: (date: string) => void;
  label?: string;
  /** The Yesterday / Today chips under it. */
  chips?: boolean;
  /** The latest day it can go to. */
  max?: string;
  /** The earliest day it can go to. */
  min?: string;
}) {
  const c = useTheme();
  const t = today();
  const blocked = (dir: -1 | 1) => (dir > 0 ? !!max && value >= max : !!min && value <= min);
  const step = (dir: -1 | 1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dir < 0 ? 'Day before' : 'Day after'}
      onPress={() => onChange(addDays(value, dir))}
      disabled={blocked(dir)}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 44,
        height: 52,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed || blocked(dir) ? 0.35 : 1,
      })}>
      <Icon name={dir < 0 ? 'chevron-left' : 'chevron-right'} size={20} color={c.accentText} strokeWidth={2.4} />
    </Pressable>
  );
  return (
    <View style={{ gap: 6 }}>
      <T variant="footnote">{label}</T>
      <View
        accessibilityLabel={`${label}: ${dayLabel(value)}`}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: c.raised,
          borderRadius: Radius.md,
          minHeight: 52,
        }}>
        {step(-1)}
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            textAlign: 'center',
            color: c.text,
            fontSize: 17,
            fontWeight: '600',
          }}>
          {dayLabel(value)}
          {value === t || value === addDays(t, -1) || value === addDays(t, 1) ? (
            <Text style={{ color: c.text2, fontWeight: '400' }}> · {formatDay(value)}</Text>
          ) : null}
        </Text>
        {step(1)}
      </View>
      {chips ? (
        <Row gap={Spacing.sm}>
          <Chip label="Yesterday" active={value === addDays(t, -1)} onPress={() => onChange(addDays(t, -1))} />
          <Chip label="Today" active={value === t} onPress={() => onChange(t)} />
        </Row>
      ) : null}
    </View>
  );
}
