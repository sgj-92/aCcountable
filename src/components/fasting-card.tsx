import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ProgressBar } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { fastingStatus, formatClock, formatDuration } from '@/lib/fasting';
import { lastMeal, type LastMeal } from '@/lib/meals';

/**
 * Intermittent-fasting status for half a row (beside the day type); ticks every 30 s.
 *
 * While fasting it just says when the eating window opens, with a small marker of when you
 * last ate. That comes from the food logged, not the window, so a late snack counts.
 * While eating: time left in the window, a bar, and when it closes.
 */
export function FastingBar({
  startMin,
  endMin,
  food,
}: {
  startMin: number;
  endMin: number;
  /** Recent food (today and yesterday at least), for when you last ate. */
  food: Parameters<typeof lastMeal>[0];
}) {
  const c = useTheme();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const s = fastingStatus(now, startMin, endMin);
  const last: LastMeal | null = s.state === 'fasting' ? lastMeal(food, now) : null;
  const box = {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 150,
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: c.surface,
  } as const;
  const headline = (text: string, color: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Icon name="clock" size={15} color={color} strokeWidth={2.2} />
      <Text
        maxFontSizeMultiplier={1.3}
        numberOfLines={1}
        style={{ flex: 1, fontSize: 15, fontWeight: '700', color, fontVariant: ['tabular-nums'] }}>
        {text}
      </Text>
    </View>
  );
  const small = { fontSize: 13, lineHeight: 17, color: c.text2, fontVariant: ['tabular-nums' as const] };

  if (s.state === 'eating') {
    const left = `${formatDuration(s.minutesLeft)} left`;
    const until = `until ${formatClock(s.changesAt)}`;
    return (
      <View accessible accessibilityLabel={`Eating window, ${left}, ${until}`} style={box}>
        {headline(left, c.accentText)}
        <ProgressBar value={s.elapsed} max={s.total} color={c.accentLine} />
        <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={small}>
          Eating · {until}
        </Text>
      </View>
    );
  }

  const opens = `Opens ${formatClock(s.changesAt)}`;
  const lastLabel = last
    ? `Last ate ${formatClock(last.minutes)}, ${formatDuration(last.ago)} ago`
    : 'Nothing logged since yesterday';
  return (
    <View accessible accessibilityLabel={`Fasting. Eating window opens at ${formatClock(s.changesAt)}. ${lastLabel}.`} style={box}>
      {headline(opens, c.info)}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {/* The marker: a dot for the last thing eaten. */}
        <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: last ? c.text2 : c.text3, marginLeft: 4 }} />
        <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[small, { flex: 1 }]}>
          {last ? `Last meal ${formatClock(last.minutes)}` : 'No meal logged'}
        </Text>
      </View>
    </View>
  );
}
