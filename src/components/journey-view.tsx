import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, Platform, Pressable, RefreshControl, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DaysOpen, JourneyStop } from '@/components/journey-road';
import { ErrorText, Loading, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Journey } from '@/lib/journey';
import { layoutJourney } from '@/lib/journey-layout';
import { journeySummary, todayIndex, type JourneyDay, type JourneyItem } from '@/lib/journey-logic';

/**
 * A journey as a road: the days behind (weight, training, how they went), today, and what's
 * planned ahead with the plan's phases. Used for your own Journey tab and a coach's view of a client.
 */
export function JourneyView({
  data,
  error,
  refreshing,
  refresh,
  overline,
  right,
  underHeader,
  dayActions,
  onOpenDay,
  own,
  onSign,
  footer,
}: {
  data: Journey | undefined;
  error: string | null;
  refreshing: boolean;
  refresh: () => void;
  /** The line above the title, given the day count. */
  overline: (days: number | null) => string;
  /** Beside the title (e.g. "This week"); with it the header pads for the status bar (a tab). */
  right?: ReactNode;
  /** Under the stats, e.g. "shares from" for a coach. */
  underHeader?: ReactNode;
  /** The buttons on an opened day (the first is the main one), and what each does. */
  dayActions: (day: JourneyDay) => { label: string; run: () => void }[];
  /** Tapping a day opens it (e.g. a coach into the client's diary) instead of expanding its card. */
  onOpenDay?: (day: JourneyDay) => void;
  /** Your own road: an unrated day asks how it went. */
  own?: boolean;
  onSign?: (item: JourneyItem) => void;
  footer: (hasPlan: boolean) => string;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const asTab = right != null;
  const [width, setWidth] = useState(0);
  // Days opened up (today starts open).
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  // Where today is relative to what's on screen: hidden above, hidden below, or in view.
  const [todayAway, setTodayAway] = useState<'above' | 'below' | null>(null);
  const list = useRef<FlatList<JourneyItem>>(null);

  const items = data?.items ?? [];
  const at = todayIndex(items);
  const summary = data ? journeySummary(data.input, items) : null;
  const todayKey = at >= 0 ? items[at].key : null;
  const isOpen = (key: string) => opened[key] ?? key === todayKey;
  const layout = layoutJourney(items, width, isOpen);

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

  const tap = (item: JourneyItem) => {
    if (item.kind === 'day' && onOpenDay) onOpenDay(item.day);
    else if (item.kind === 'day') setOpened((o) => ({ ...o, [item.key]: !isOpen(item.key) }));
    else onSign?.(item);
  };

  const header = (
    <View style={{ paddingTop: asTab ? insets.top + Spacing.md : Spacing.sm, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.sm, gap: Spacing.sm, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ gap: 2, flexShrink: 1 }}>
          <T variant="footnote" style={{ fontWeight: '600' }}>
            {overline(summary ? summary.days : null)}
          </T>
          <T variant="largeTitle">Journey</T>
        </View>
        {right}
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
      {underHeader}
    </View>
  );

  return (
    <DaysOpen.Provider value={!!onOpenDay}>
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
          extraData={opened}
          renderItem={({ item, index }) => (
            <JourneyStop
              item={item}
              index={index}
              width={width}
              todayAt={at}
              stop={layout[index]}
              expanded={item.kind === 'day' && isOpen(item.key)}
              actions={item.kind === 'day' ? dayActions(item.day).map((a) => ({ label: a.label, onPress: a.run })) : undefined}
              own={own}
              onPress={item.kind === 'day' || ((item.kind === 'phase' || item.kind === 'finish') && onSign) ? () => tap(item) : undefined}
            />
          )}
          getItemLayout={(_, index) => ({ length: layout[index]?.height ?? 0, offset: layout[index]?.offset ?? 0, index })}
          initialScrollIndex={Math.max(0, at - 1)}
          initialNumToRender={8}
          windowSize={9}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 40 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListFooterComponent={
            <View style={{ alignItems: 'center', paddingTop: Spacing.lg, paddingBottom: insets.bottom + (asTab ? 110 : 40), gap: 4 }}>
              <Text style={{ fontSize: 22 }}>✨</Text>
              <T variant="footnote" style={{ textAlign: 'center', paddingHorizontal: Spacing.xl }}>
                {footer(!!data.input.plan)}
              </T>
            </View>
          }
        />
      ) : null}
      {todayAway ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + (asTab ? (Platform.OS === 'web' ? 70 : 96) : 24), alignItems: 'center' }}>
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
    </DaysOpen.Provider>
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
