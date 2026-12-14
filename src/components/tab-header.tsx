import { Pressable, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Large-title header for a tab: a small line above the 34 pt title, and optionally a
 * ‹ › control (with a calendar between them) and a "Today" pill to jump back.
 */
export function TabHeader({
  title,
  sub,
  onPrev,
  onNext,
  nextDim,
  back,
  unit = 'day',
  onShare,
  onCalendar,
}: {
  /** A share button before the arrows (Today: share the day as a picture). */
  onShare?: () => void;
  /** Opens a date picker: a calendar between the arrows, and the title opens it too. */
  onCalendar?: () => void;
  /** For the arrows' spoken labels: "Previous day", "Next week". */
  unit?: 'day' | 'week';
  title: string;
  sub?: string;
  onPrev?: () => void;
  onNext?: () => void;
  /** Draw › in text3 (e.g. on today, where the future is for planning). */
  nextDim?: boolean;
  back?: { label: string; onPress: () => void } | null;
}) {
  const c = useTheme();
  // A date ("Wed 30 Dec") beside the controls: a little smaller so it fits on a phone.
  const long = !!onPrev && title.length > 7;
  const titleText = (
    <T variant="largeTitle" numberOfLines={1} style={long ? { fontSize: 28, lineHeight: 34 } : undefined}>
      {title}
    </T>
  );
  return (
    <View style={{ gap: 2, paddingBottom: 2 }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center', minHeight: 28 }}>
        {sub ? (
          <T variant="footnote" style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
            {sub}
          </T>
        ) : (
          <View />
        )}
        {back ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={back.label}
            onPress={back.onPress}
            hitSlop={8}
            style={({ pressed }) => ({
              height: 28,
              paddingHorizontal: 12,
              borderRadius: 14,
              backgroundColor: pressed ? c.pressed : c.raised,
              justifyContent: 'center',
            })}>
            <T color={c.text} style={{ fontSize: 13, lineHeight: 16, fontWeight: '700' }}>
              {back.label.replace(/^Back to /, '').replace(/^./, (s) => s.toUpperCase())}
            </T>
          </PressableScale>
        ) : null}
      </Row>
      <Row style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        {onCalendar ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${title}. Pick a day`}
            onPress={onCalendar}
            style={({ pressed }) => ({ flexShrink: 1, opacity: pressed ? 0.6 : 1 })}>
            {titleText}
          </Pressable>
        ) : (
          <View style={{ flexShrink: 1 }}>{titleText}</View>
        )}
        {onPrev && onNext ? (
          <Row gap={Spacing.sm}>
            {onShare ? (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Share this day as a picture"
                onPress={onShare}
                style={({ pressed }) => ({
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  backgroundColor: pressed ? c.pressed : c.raised,
                  alignItems: 'center',
                  justifyContent: 'center',
                })}>
                <Icon name="share" size={20} color={c.text} strokeWidth={2.1} />
              </PressableScale>
            ) : null}
            <View style={{ flexDirection: 'row', height: 44, borderRadius: 22, backgroundColor: c.raised, overflow: 'hidden' }}>
              <Segment icon="chevron-left" label={`Previous ${unit}`} onPress={onPrev} />
              {onCalendar ? <Segment icon="calendar" label="Pick a day" onPress={onCalendar} size={18} /> : null}
              <Segment icon="chevron-right" label={`Next ${unit}`} onPress={onNext} color={nextDim ? c.text3 : undefined} />
            </View>
          </Row>
        ) : null}
      </Row>
    </View>
  );
}

function Segment({
  icon,
  label,
  onPress,
  color,
  size = 20,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  size?: number;
}) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 42,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? c.pressed : 'transparent',
      })}>
      <Icon name={icon} size={size} color={color ?? c.text} strokeWidth={2.3} />
    </Pressable>
  );
}
