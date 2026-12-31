import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, RefreshControl, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { JourneyStop } from '@/components/journey-road';
import { ErrorText, Loading, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import { loadJourney, rememberJourney } from '@/lib/journey';
import { layoutJourney } from '@/lib/journey-layout';
import { journeySummary, todayIndex, type JourneyItem } from '@/lib/journey-logic';

/**
 * Your journey as a road: the days behind you (weight, training, how you and your coach felt
 * about them), where you are today, and what's planned ahead with your plan's phases.
 */
export default function JourneyScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const day = today();
  const { data, error, refreshing, refresh } = useAsync(async () => {
    const j = await loadJourney(day);
    rememberJourney(j);
    return j;
  }, day);
  const [width, setWidth] = useState(0);
  // Where today is relative to what's on screen: hidden above, hidden below, or in view.
  const [todayAway, setTodayAway] = useState<'above' | 'below' | null>(null);
  const list = useRef<FlatList<JourneyItem>>(null);

  const items = data?.items ?? [];
  const at = todayIndex(items);
  const summary = data ? journeySummary(data.input, items) : null;
  const layout = layoutJourney(items, width);

  const todayRef = useRef(at);
  useEffect(() => {
    todayRef.current = at;
  }, [at]);
  // FlatList needs the same function every render.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const idx = viewableItems.map((v) => v.index ?? -1).filter((i) => i >= 0);
    const t = todayRef.current;
    if (!idx.length || t < 0) return;
    setTodayAway(idx.includes(t) ? null : Math.max(...idx) < t ? 'below' : 'above');
  });

  const toToday = useCallback(() => {
    if (at >= 0) list.current?.scrollToIndex({ index: at, viewPosition: 0.4, animated: true });
  }, [at]);

  const open = (item: JourneyItem) => {
    if (item.kind === 'day') router.push({ pathname: '/journey-day', params: { date: item.day.date } });
    else if (item.kind === 'phase' || item.kind === 'finish') router.push('/training-plan');
  };

  const header = (
    <View style={{ paddingTop: insets.top + Spacing.md, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm, gap: Spacing.sm, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ gap: 2, flexShrink: 1 }}>
          <T variant="footnote" style={{ fontWeight: '600' }}>
            {summary ? `Day ${summary.days.toLocaleString('en-GB')} of your journey` : 'Your road so far'}
          </T>
          <T variant="largeTitle">Journey</T>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/week')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            height: 34,
            paddingHorizontal: 12,
            borderRadius: Radius.pill,
            backgroundColor: pressed ? c.pressed : c.raised,
            marginBottom: 6,
          })}>
          <Icon name="calendar" size={15} color={c.text} />
          <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>This week</Text>
        </Pressable>
      </View>
      {summary && summary.first != null ? (
        <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
          <Stat label="Start" value={`${summary.first.toFixed(1)} kg`} />
          <Stat label="Now" value={`${summary.now!.toFixed(1)} kg`} />
          <Stat
            label="Change"
            value={`${summary.change! > 0 ? '+' : summary.change! < 0 ? '−' : ''}${Math.abs(summary.change!).toFixed(1)} kg`}
            color={summary.change! < 0 ? c.good : summary.change! > 0 ? c.warn : c.text}
          />
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }} onLayout={(e) => setWidth(Math.min(e.nativeEvent.layout.width, 720))}>
      {header}
      {!data ? (
        <View style={{ padding: Spacing.lg }}>{error ? <ErrorText message={error} /> : <Loading />}</View>
      ) : width > 0 ? (
        <FlatList
          ref={list}
          data={items}
          keyExtractor={(i) => i.key}
          style={{ alignSelf: 'center', width }}
          renderItem={({ item, index }) => <JourneyStop item={item} index={index} width={width} todayAt={at} stop={layout[index]} onPress={item.kind === 'month' || item.kind === 'start' || item.kind === 'milestone' ? undefined : () => open(item)} />}
          getItemLayout={(_, index) => ({ length: layout[index]?.height ?? 0, offset: layout[index]?.offset ?? 0, index })}
          initialScrollIndex={Math.max(0, at - 1)}
          initialNumToRender={8}
          windowSize={9}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 40 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListFooterComponent={
            <View style={{ alignItems: 'center', paddingTop: Spacing.lg, paddingBottom: insets.bottom + 110, gap: 4 }}>
              <Text style={{ fontSize: 22 }}>✨</Text>
              <T variant="footnote" style={{ textAlign: 'center', paddingHorizontal: Spacing.xl }}>
                {data.input.plan ? 'The road beyond your plan is yours to write.' : 'Plan training with the coach to see the road ahead.'}
              </T>
            </View>
          }
        />
      ) : null}
      {todayAway ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + (Platform.OS === 'web' ? 70 : 96), alignItems: 'center' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to today"
            onPress={toToday}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              height: 40,
              paddingHorizontal: 16,
              borderRadius: Radius.pill,
              backgroundColor: pressed ? c.accentPressed : c.accent,
              shadowColor: '#000',
              shadowOpacity: 0.2,
              shadowRadius: 10,
              shadowOffset: { width: 0, height: 4 },
              elevation: 6,
            })}>
            <Text style={{ color: c.onAccent, fontSize: 15, fontWeight: '800' }}>{todayAway === 'below' ? '↓' : '↑'}</Text>
            <Text style={{ color: c.onAccent, fontSize: 14, fontWeight: '700' }}>Back to today</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  const c = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.surface, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12, gap: 1 }}>
      <Text style={{ color: c.text2, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' }}>{label}</Text>
      <Text style={{ color: color ?? c.text, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] }} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
