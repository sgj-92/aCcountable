import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import { showMenu } from '@/components/menu';
import { Card, Row, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addWater, getWater, litres } from '@/lib/water';

/** A day's water: loaded when the screen is shown, added to straight away and saved behind it. */
export function useWater(date: string) {
  const [ml, setMl] = useState<number | null>(null);
  const load = useCallback(() => {
    getWater(date).then(setMl, () => setMl((v) => v ?? 0));
  }, [date]);
  useFocusEffect(load);
  const add = (delta: number) => {
    setMl((v) => Math.max(0, (v ?? 0) + delta));
    addWater(date, delta).then(setMl, load);
  };
  return { ml, add };
}

const GOALS = [1500, 2000, 2500, 3000, 3500, 4000];

/** Today: water against the day's goal, with buttons to add a glass or a bottle. */
export function WaterCard({ ml, target, onAdd, onGoal }: { ml: number | null; target: number; onAdd: (delta: number) => void; onGoal: (ml: number) => void }) {
  const c = useTheme();
  const water = c.info;
  const share = ml == null ? 0 : Math.min(1, ml / target);
  const chooseGoal = () =>
    showMenu(
      GOALS.map((g) => ({ label: `${litres(g)}${g === target ? ' ✓' : ''}`, onPress: () => onGoal(g) })),
      'Daily water goal',
    );
  const btn = (label: string, delta: number, a11y: string) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      disabled={ml == null || (delta < 0 && !ml)}
      onPress={() => onAdd(delta)}
      style={({ pressed }) => ({
        minHeight: 36,
        paddingHorizontal: Spacing.md,
        borderRadius: Radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? c.pressed : c.raised,
        opacity: ml == null || (delta < 0 && !ml) ? 0.4 : 1,
      })}>
      <T style={{ fontWeight: '600' }}>{label}</T>
    </Pressable>
  );
  return (
    <Card style={{ gap: Spacing.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ fontWeight: '600' }}>Water</T>
        <Pressable accessibilityRole="button" accessibilityLabel={`Daily water goal ${litres(target)}, change`} hitSlop={8} onPress={chooseGoal}>
          <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
            <T style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{ml == null ? '–' : litres(ml)}</T>
            {` / ${litres(target)}`}
            <T variant="footnote" color={c.accentText}>
              {'  Goal'}
            </T>
          </T>
        </Pressable>
      </Row>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.track, overflow: 'hidden' }}>
        <View style={{ width: `${share * 100}%`, height: '100%', backgroundColor: water }} />
      </View>
      <Row gap={Spacing.sm}>
        {btn('+250 ml', 250, 'Add a glass, 250 millilitres')}
        {btn('+500 ml', 500, 'Add a bottle, 500 millilitres')}
        <View style={{ flex: 1 }} />
        {btn('−250', -250, 'Take off 250 millilitres')}
      </Row>
    </Card>
  );
}
