import { useEffect } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { G, Path } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { Radius } from '@/constants/theme';
import { useTheme, useThemeMode } from '@/hooks/use-theme';
import { dayName } from '@/lib/dates';
import {
  dayTone,
  EFFORT_LABEL,
  FOOD_LABEL,
  pathOf,
  roadPoints,
  VERDICT_LABEL,
  type JourneyDay,
  type JourneyItem,
  type Mood,
} from '@/lib/journey-logic';

/** Every stop on the road is this tall, so the road flows as one smooth wave. */
export const STOP_HEIGHT = 204;
const ROAD = 28;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso: string) => `${dayName(iso)} ${+iso.slice(8)} ${MONTHS[+iso.slice(5, 7) - 1]}`;

export function useRoadColours() {
  const c = useTheme();
  const { scheme } = useThemeMode();
  const dark = scheme === 'dark';
  return {
    verge: dark ? 'rgba(74,222,128,0.07)' : '#DCE8D3',
    edge: dark ? '#3A3E36' : '#2E322A',
    asphalt: dark ? '#262923' : '#4A4F44',
    lines: dark ? 'rgba(242,244,236,0.55)' : 'rgba(255,255,255,0.85)',
    trail: c.accent,
    trailGlow: dark ? 'rgba(91,130,240,0.35)' : 'rgba(65,105,225,0.30)',
  };
}

/** The amplitude of the road's wave: how far towards the edge it swings. */
export const swing = (width: number) => Math.max(60, Math.min(width / 2 - 46, 180));

/** Where along the stop the card can reach without touching the road. */
function cardBox(width: number, side: 1 | -1) {
  const cx = width / 2;
  const a = swing(width);
  const inset = 26;
  const reach = a * Math.sin((Math.PI * inset) / STOP_HEIGHT) - ROAD / 2 - 12;
  const cardW = Math.max(150, cx + reach - 14);
  return side === 1 ? { left: 14, width: cardW, top: inset, bottom: inset } : { right: 14, width: cardW, top: inset, bottom: inset };
}

function RoadSegment({ width, side, part }: { width: number; side: 1 | -1; part: 'past' | 'future' | 'today' }) {
  const r = useRoadColours();
  const a = swing(width);
  // Drawn a little past the top and bottom and cut off there, so each stop's road meets the
  // next along a straight line, without a seam.
  const over = 0.12;
  const pieces: { from: number; to: number; future: boolean }[] =
    part === 'today'
      ? [
          { from: -over, to: 0.5, future: false },
          { from: 0.5, to: 1 + over, future: true },
        ]
      : [{ from: -over, to: 1 + over, future: part === 'future' }];
  return (
    <Svg width={width} height={STOP_HEIGHT} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      {pieces.map((p) => {
        const d = pathOf(roadPoints(width, STOP_HEIGHT, side, a, p.from, p.to, 24));
        return (
          <G key={p.from} opacity={p.future ? 0.5 : 1}>
            <Path d={d} stroke={r.verge} strokeWidth={ROAD + 28} fill="none" strokeLinecap="butt" strokeLinejoin="round" />
            <Path d={d} stroke={r.edge} strokeWidth={ROAD + 6} fill="none" strokeLinecap="butt" strokeLinejoin="round" />
            <Path d={d} stroke={r.asphalt} strokeWidth={ROAD} fill="none" strokeLinecap="butt" strokeLinejoin="round" />
            {p.future ? (
              <Path d={d} stroke={r.lines} strokeWidth={2} fill="none" strokeDasharray="7 10" strokeLinecap="round" />
            ) : (
              <>
                <Path d={d} stroke={r.trailGlow} strokeWidth={10} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                <Path d={d} stroke={r.trail} strokeWidth={3.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </>
            )}
          </G>
        );
      })}
    </Svg>
  );
}

/** The pulsing "you are here" marker on today's stop. */
function YouMarker() {
  const c = useTheme();
  const reduce = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (!reduce) pulse.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false);
  }, [pulse, reduce]);
  const halo = useAnimatedStyle(() => ({ opacity: 0.45 * (1 - pulse.value), transform: [{ scale: 1 + pulse.value * 0.9 }] }));
  return (
    <View style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ position: 'absolute', width: 52, height: 52, borderRadius: 26, backgroundColor: c.accent }, halo]} />
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          backgroundColor: c.accent,
          borderWidth: 4,
          borderColor: '#FFFFFF',
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: c.accent,
          shadowOpacity: 0.5,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
          elevation: 6,
        }}>
        <Icon name="person" size={22} color="#FFFFFF" strokeWidth={2.4} />
      </View>
    </View>
  );
}

function Stop({ item }: { item: JourneyItem }) {
  const c = useTheme();
  const ring = { borderWidth: 3, borderColor: '#FFFFFF', alignItems: 'center' as const, justifyContent: 'center' as const };
  const shadow = { shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 4 };
  if (item.kind === 'day') {
    if (item.day.when === 'today') return <YouMarker />;
    const tone = dayTone(item.day);
    const bg = item.day.when === 'future' ? c.surface : tone === 'good' ? c.good : tone === 'mixed' ? c.warn : tone === 'off' ? c.alert : c.surface;
    const fg = item.day.when === 'future' || !tone ? c.text : '#FFFFFF';
    return (
      <View style={[{ width: 36, height: 36, borderRadius: 18, backgroundColor: bg }, ring, shadow, item.day.when === 'future' ? { borderColor: c.line } : null]}>
        <Text style={{ color: fg, fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{+item.day.date.slice(8)}</Text>
      </View>
    );
  }
  const glyph = { start: '🚩', phase: '⛳️', finish: '🏁', month: '🗓️', milestone: '🏆' }[item.kind];
  const bg = item.kind === 'phase' ? c.training : item.kind === 'milestone' ? c.good : item.kind === 'month' ? c.raised : c.text;
  return (
    <View style={[{ width: 40, height: 40, borderRadius: 12, backgroundColor: bg, transform: [{ rotate: '45deg' }] }, ring, shadow]}>
      <Text style={{ fontSize: 17, transform: [{ rotate: '-45deg' }] }}>{glyph}</Text>
    </View>
  );
}

function Pill({ text, tone }: { text: string; tone: 'good' | 'mixed' | 'off' | 'coach' | 'plain' | 'training' }) {
  const c = useTheme();
  const map = {
    good: [c.goodBg, c.good],
    mixed: [c.warnBg, c.warn],
    off: [c.alertBg, c.alert],
    coach: [c.accentBg, c.accentText],
    training: [c.trainingBg, c.training],
    plain: [c.raised, c.text2],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: Radius.pill, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={{ color: fg, fontSize: 11.5, fontWeight: '700' }} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

const moodTone = (m: Mood) => (m === 'on' ? 'good' : m === 'mostly' ? 'mixed' : 'off');
const verdictColour = (c: ReturnType<typeof useTheme>, v: string) => (v === 'great' || v === 'good' ? c.good : v === 'mixed' ? c.warn : c.alert);
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-GB');

function Line({ glyph, text, color, bold }: { glyph: string; text: string; color?: string; bold?: boolean }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ fontSize: 12, width: 16, textAlign: 'center' }}>{glyph}</Text>
      <Text style={{ flex: 1, color: color ?? c.text, fontSize: 13, fontWeight: bold ? '700' : '500', fontVariant: ['tabular-nums'] }} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function DayCard({ day }: { day: JourneyDay }) {
  const c = useTheme();
  const future = day.when === 'future';
  const missed = day.when !== 'future' ? day.planned.filter((p) => p.status === 'skipped' || (p.status === 'planned' && day.when === 'past')) : [];
  const training = future ? day.planned : day.training;
  // Today: what's still to do from the plan, beside what's done.
  const toDo = day.when === 'today' ? day.planned.filter((p) => p.status === 'planned') : [];
  const recentUnrated = day.when !== 'future' && day.food == null && day.effort == null;
  return (
    <View style={{ gap: 5 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <Text style={{ color: c.text, fontSize: 14, fontWeight: '800' }} numberOfLines={1}>
          {day.when === 'today' ? 'Today' : shortDate(day.date)}
        </Text>
        {day.when === 'today' ? <Pill text="You are here" tone="coach" /> : day.phase ? <Pill text={`${day.phase.name} · W${day.phase.week}`} tone="training" /> : null}
      </View>
      {day.weight != null ? (
        <Line
          glyph="⚖️"
          bold
          text={`${day.weight.toFixed(1)} kg${day.weightChange ? `  ${day.weightChange < 0 ? '↓' : '↑'}${Math.abs(day.weightChange).toFixed(1)}` : ''}`}
        />
      ) : null}
      {training.length ? (
        <Line
          glyph={future ? '📅' : '🏋️'}
          color={c.training}
          text={training
            .slice(0, 2)
            .map((t) => `${t.label} ${t.minutes}′`)
            .join(' · ')
            .concat(training.length > 2 ? ` +${training.length - 2}` : '')}
        />
      ) : null}
      {toDo.length ? <Line glyph="📅" color={c.training} text={`${toDo.map((t) => `${t.label} ${t.minutes}′`).join(' · ')}`} /> : null}
      {missed.length ? <Line glyph="⏭️" color={c.warn} text={`Missed ${missed.map((m) => m.label).join(', ')}`} /> : null}
      {day.dayTypes.length && (future || !training.length) ? <Line glyph="🗂️" color={c.text2} text={day.dayTypes.join(' + ')} /> : null}
      {!future && (day.eaten ?? 0) > 0 ? (
        <Line glyph="🍽️" color={c.text2} text={`${fmtInt(day.eaten!)}${day.target ? ` / ${fmtInt(day.target)}` : ''} kcal${day.closed ? ' · closed' : ''}`} />
      ) : null}
      {day.reviews.slice(-1).map((r) => (
        <Line
          key={r.verdict}
          glyph="📣"
          bold
          color={verdictColour(c, r.verdict)}
          text={`${r.coach ? r.coach.split(' ')[0] : 'Coach'}: ${VERDICT_LABEL[r.verdict]}`}
        />
      ))}
      {day.food || day.effort ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 1 }}>
          {day.food ? <Pill text={`🍽 ${FOOD_LABEL[day.food]}`} tone={moodTone(day.food)} /> : null}
          {day.effort ? <Pill text={`💪 ${EFFORT_LABEL[day.effort]}`} tone={moodTone(day.effort)} /> : null}
        </View>
      ) : recentUnrated ? (
        <Text style={{ color: c.accentText, fontSize: 12.5, fontWeight: '700' }}>How did it go? Rate your day ›</Text>
      ) : null}
      {future && !training.length && !day.dayTypes.length ? <Text style={{ color: c.text3, fontSize: 12.5 }}>Nothing planned</Text> : null}
    </View>
  );
}

function SignCard({ item }: { item: Exclude<JourneyItem, { kind: 'day' }> }) {
  const c = useTheme();
  const over = (t: string, color: string) => (
    <Text style={{ color, fontSize: 11, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase' }}>{t}</Text>
  );
  const big = (t: string, color = c.text) => (
    <Text style={{ color, fontSize: 19, fontWeight: '800', letterSpacing: -0.3 }} numberOfLines={2}>
      {t}
    </Text>
  );
  const small = (t: string) => (
    <Text style={{ color: c.text2, fontSize: 12.5 }} numberOfLines={3}>
      {t}
    </Text>
  );
  switch (item.kind) {
    case 'start':
      return (
        <View style={{ gap: 3 }}>
          {over('The start', c.text2)}
          {big(shortDate(item.date))}
          {small(item.weight != null ? `Starting weight ${item.weight.toFixed(1)} kg` : 'Where your road begins')}
        </View>
      );
    case 'phase':
      return (
        <View style={{ gap: 3 }}>
          {over(`Phase ${item.number}`, c.training)}
          {big(item.name, c.training)}
          {item.focus ? small(item.focus) : null}
          {small(`${item.weeks} week${item.weeks === 1 ? '' : 's'} from ${shortDate(item.date)}`)}
        </View>
      );
    case 'finish':
      return (
        <View style={{ gap: 3 }}>
          {over('Finish line', c.text2)}
          {big(item.name)}
          {small(`Plan ends ${shortDate(item.date)}`)}
        </View>
      );
    case 'milestone':
      return (
        <View style={{ gap: 3 }}>
          {over('Milestone', c.good)}
          {big(`${item.kg} kg ${item.direction}`, c.good)}
          {small(`Reached ${shortDate(item.date)}`)}
        </View>
      );
    case 'month':
      return big(item.label, c.text2);
  }
}

/** One stop on the road: its stretch of road, its marker, and its card on the other side. */
export function JourneyStop({
  item,
  index,
  width,
  todayAt,
  onPress,
}: {
  item: JourneyItem;
  index: number;
  width: number;
  todayAt: number;
  onPress?: () => void;
}) {
  const c = useTheme();
  const side: 1 | -1 = index % 2 === 0 ? 1 : -1;
  const part = index < todayAt ? 'past' : index > todayAt ? 'future' : 'today';
  const nodeX = width / 2 + side * swing(width);
  // The card sits on the other side of the road from its stop.
  const box = cardBox(width, side);
  const isToday = item.kind === 'day' && item.day.when === 'today';
  const plain = item.kind === 'month';
  const tint =
    item.kind === 'phase' ? c.trainingBg : item.kind === 'milestone' ? c.goodBg : plain ? 'transparent' : c.surface;
  const future = item.kind === 'day' && item.day.when === 'future';
  const markerSize = isToday ? 52 : item.kind === 'day' ? 36 : 40;
  return (
    <View style={{ height: STOP_HEIGHT, width }}>
      <RoadSegment width={width} side={side} part={part} />
      <View style={{ position: 'absolute', left: nodeX - markerSize / 2, top: STOP_HEIGHT / 2 - markerSize / 2 }} pointerEvents="none">
        <Stop item={item} />
      </View>
      <View style={{ position: 'absolute', ...box, justifyContent: 'center', alignItems: side === 1 ? 'flex-end' : 'flex-start' }} pointerEvents="box-none">
        <Pressable
          accessibilityRole={onPress ? 'button' : undefined}
          onPress={onPress}
          disabled={!onPress}
          style={({ pressed }) => ({
            width: '100%',
            maxHeight: STOP_HEIGHT - 52,
            overflow: 'hidden',
            backgroundColor: tint,
            borderRadius: 18,
            paddingHorizontal: plain ? 4 : 13,
            paddingVertical: plain ? 0 : 11,
            borderWidth: isToday ? 2 : future ? 1 : 0,
            borderColor: isToday ? c.accent : c.line,
            borderStyle: future ? 'dashed' : 'solid',
            opacity: pressed ? 0.85 : 1,
            transform: [{ scale: pressed ? 0.98 : 1 }],
            ...(plain
              ? null
              : Platform.select({
                  web: { boxShadow: '0 4px 18px rgba(0,0,0,0.08)' },
                  default: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
                })),
          })}>
          {item.kind === 'day' ? <DayCard day={item.day} /> : <SignCard item={item} />}
        </Pressable>
      </View>
    </View>
  );
}
