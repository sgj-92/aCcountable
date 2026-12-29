import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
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

/** Whether the water card is folded to one line (kept on this phone). */
const FOLDED = 'water-folded';
let folded: boolean | null = null;
const listeners = new Set<() => void>();
AsyncStorage.getItem(FOLDED).then(
  (v) => {
    folded = v === '1';
    listeners.forEach((l) => l());
  },
  () => {},
);
function useFolded(): [boolean, (v: boolean) => void] {
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => folded ?? false,
  );
  const set = (v: boolean) => {
    folded = v;
    listeners.forEach((l) => l());
    AsyncStorage.setItem(FOLDED, v ? '1' : '0').catch(() => {});
  };
  return [value, set];
}

/**
 * Today: water against the day's goal. One slim line with a quick +250 ml; open it for the bar,
 * a bottle, taking some off and the goal. Folded or open is remembered.
 */
export function WaterCard({ ml, target, onAdd, onGoal }: { ml: number | null; target: number; onAdd: (delta: number) => void; onGoal: (ml: number) => void }) {
  const c = useTheme();
  const [isFolded, setFolded] = useFolded();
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
      hitSlop={4}
      style={({ pressed }) => ({
        height: 30,
        paddingHorizontal: 12,
        borderRadius: Radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? c.pressed : c.raised,
        opacity: ml == null || (delta < 0 && !ml) ? 0.4 : 1,
      })}>
      <T variant="footnote" style={{ fontWeight: '600', color: c.text }}>
        {label}
      </T>
    </Pressable>
  );
  return (
    <Card style={{ gap: 10, paddingVertical: 12 }}>
      <Row gap={Spacing.sm}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !isFolded }}
          accessibilityLabel={`Water, ${ml == null ? 'loading' : litres(ml)} of ${litres(target)}. ${isFolded ? 'Show more' : 'Show less'}`}
          onPress={() => setFolded(!isFolded)}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
          <Icon name="drop" size={18} color={water} strokeWidth={2.2} />
          <T style={{ fontWeight: '600' }}>Water</T>
          <T variant="footnote" style={{ fontVariant: ['tabular-nums'], flexShrink: 1 }} numberOfLines={1}>
            <T variant="footnote" style={{ fontWeight: '700', color: c.text, fontVariant: ['tabular-nums'] }}>
              {ml == null ? '–' : litres(ml)}
            </T>
            {` / ${litres(target)}`}
          </T>
          <View style={{ flex: 1 }} />
        </Pressable>
        {btn('+250 ml', 250, 'Add a glass, 250 millilitres')}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isFolded ? 'Show more water options' : 'Show fewer water options'}
          hitSlop={10}
          onPress={() => setFolded(!isFolded)}>
          <View style={{ transform: [{ rotate: isFolded ? '0deg' : '180deg' }] }}>
            <Icon name="chevron-down" size={18} color={c.text3} strokeWidth={2.2} />
          </View>
        </Pressable>
      </Row>
      {isFolded ? (
        <View style={{ height: 3, borderRadius: 2, backgroundColor: c.track, overflow: 'hidden' }}>
          <View style={{ width: `${share * 100}%`, height: '100%', backgroundColor: water }} />
        </View>
      ) : (
        <>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.track, overflow: 'hidden' }}>
            <View style={{ width: `${share * 100}%`, height: '100%', backgroundColor: water }} />
          </View>
          <Row gap={Spacing.sm}>
            {btn('+500 ml', 500, 'Add a bottle, 500 millilitres')}
            {btn('−250', -250, 'Take off 250 millilitres')}
            <View style={{ flex: 1 }} />
            <Pressable accessibilityRole="button" accessibilityLabel={`Daily water goal ${litres(target)}, change`} hitSlop={8} onPress={chooseGoal}>
              <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
                Goal {litres(target)}
              </T>
            </Pressable>
          </Row>
        </>
      )}
    </Card>
  );
}
