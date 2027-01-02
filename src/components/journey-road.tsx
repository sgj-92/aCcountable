import { createContext, useContext, useEffect } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { G, Path } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { Radius } from '@/constants/theme';
import { useTheme, useThemeMode } from '@/hooks/use-theme';
import { dayName } from '@/lib/dates';
import { dayTone, doneTraining, EFFORT_LABEL, FOOD_LABEL, type JourneyDay, type JourneyItem, missedOn, type Mood, reviewLine } from '@/lib/journey-logic';
import { checklistDayText } from '@/lib/checklist-logic';
import { hasBadges, ROAD_WIDTH, summaryParts, type StopLayout } from '@/lib/journey-layout';
/** True where tapping a day opens it (a coach's view) rather than expanding its card. */
export const DaysOpen = createContext(false);

const ROAD = ROAD_WIDTH;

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

function RoadSegment({ width, stop, part }: { width: number; stop: StopLayout; part: 'past' | 'future' | 'today' }) {
  const r = useRoadColours();
  // Each row draws the road from the stop before to the stop after, cut off at its own top and
  // bottom; neighbouring rows draw the same curve, so the road runs on without a seam.
  const pieces =
    part === 'today'
      ? [
          { d: stop.before, dash: stop.dashOffset, future: false },
          { d: stop.after, dash: stop.dashOffsetAfter, future: true },
        ]
      : [{ d: stop.path, dash: stop.dashOffset, future: part === 'future' }];
  return (
    <Svg width={width} height={stop.height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      {pieces.map((p, k) => (
        <G key={k} opacity={p.future ? 0.5 : 1}>
          <Path d={p.d} stroke={r.verge} strokeWidth={ROAD + 28} fill="none" strokeLinecap="butt" strokeLinejoin="round" />
          <Path d={p.d} stroke={r.edge} strokeWidth={ROAD + 6} fill="none" strokeLinecap="butt" strokeLinejoin="round" />
          <Path d={p.d} stroke={r.asphalt} strokeWidth={ROAD} fill="none" strokeLinecap="butt" strokeLinejoin="round" />
          {p.future ? (
            <Path d={p.d} stroke={r.lines} strokeWidth={2} fill="none" strokeDasharray="7 10" strokeDashoffset={p.dash} strokeLinecap="round" />
          ) : (
            <>
              <Path d={p.d} stroke={r.trailGlow} strokeWidth={10} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              <Path d={p.d} stroke={r.trail} strokeWidth={3.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
        </G>
      ))}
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
const verdictTone = (v: string) => (v === 'great' || v === 'good' ? 'good' : v === 'mixed' ? 'mixed' : 'off');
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

/** The date, and today's "You are here" or the plan phase, with an arrow to open or close the card. */
function DayHead({ day, open }: { day: JourneyDay; open: boolean }) {
  // Folded up, a day shows just its date: the phase and "You are here" wait until it's opened.
  const c = useTheme();
  const opens = useContext(DaysOpen);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ color: c.text, fontSize: 14, fontWeight: '800', flexShrink: 0 }} numberOfLines={1}>
        {day.when === 'today' ? 'Today' : shortDate(day.date)}
      </Text>
      <View style={{ flexShrink: 1, flexGrow: 1, alignItems: 'flex-end' }}>
        {!open ? null : day.when === 'today' ? <Pill text="You are here" tone="coach" /> : day.phase ? <Pill text={`${day.phase.name} · W${day.phase.week}`} tone="training" /> : null}
      </View>
      <View style={{ transform: [{ rotate: opens ? '-90deg' : open ? '180deg' : '0deg' }] }}>
        <Icon name="chevron-down" size={14} color={c.text3} strokeWidth={2.4} />
      </View>
    </View>
  );
}

/** A round badge: food, effort, the coach's verdict or a missed session, coloured by how it went. */
function Badge({ glyph, tone }: { glyph: string; tone: 'good' | 'mixed' | 'off' | 'note' }) {
  const c = useTheme();
  const bg = { good: c.goodBg, mixed: c.warnBg, off: c.alertBg, note: c.accentBg }[tone];
  const fg = { good: c.good, mixed: c.warn, off: c.alert, note: c.accentText }[tone];
  return (
    <View style={{ width: 26, height: 22, borderRadius: 11, backgroundColor: bg, borderWidth: 1.5, borderColor: fg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 11 }}>{glyph}</Text>
    </View>
  );
}

/** All the daily items done: green; some: amber; none: red (today stays neutral until it's done). */
function checklistTone(day: JourneyDay): 'good' | 'mixed' | 'off' | 'note' {
  const k = day.checklist!;
  if (k.total ? k.done >= k.total : k.extra > 0) return 'good';
  if (day.when === 'today') return 'note';
  return k.done || k.extra ? 'mixed' : 'off';
}

/** A day folded up: the date, one line of what happened, and badges for how it went. */
function CompactDay({ day }: { day: JourneyDay }) {
  const c = useTheme();
  const parts = summaryParts(day);
  const missed = missedOn(day).length > 0;
  const review = day.reviews[day.reviews.length - 1];
  return (
    <View style={{ gap: 5 }}>
      <DayHead day={day} open={false} />
      {parts.length ? (
        <Text style={{ color: day.when === 'future' ? c.training : c.text2, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] }} numberOfLines={1}>
          {parts.join(' · ')}
        </Text>
      ) : null}
      {hasBadges(day) ? (
        <View style={{ flexDirection: 'row', gap: 4, marginTop: 1 }}>
          {day.food ? <Badge glyph="🍽" tone={moodTone(day.food)} /> : null}
          {day.effort ? <Badge glyph="💪" tone={moodTone(day.effort)} /> : null}
          {review ? (
            <Badge
              glyph={review.verdict ? '📣' : review.met ? '☑️' : '💬'}
              tone={review.verdict ? verdictTone(review.verdict) : review.met ? ({ yes: 'good', partly: 'mixed', no: 'off' } as const)[review.met] : 'note'}
            />
          ) : null}
          {missed ? <Badge glyph="⏭️" tone="off" /> : null}
          {day.checklist ? <Badge glyph="📋" tone={checklistTone(day)} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** A button on an opened day; the first is the main one. */
export interface DayAction {
  label: string;
  onPress: () => void;
}

function DayCard({ day, actions = [], own }: { day: JourneyDay; actions?: DayAction[]; own?: boolean }) {
  const c = useTheme();
  const future = day.when === 'future';
  const missed = missedOn(day);
  const training = future ? day.planned : doneTraining(day);
  // Today: what's still to do from the plan, beside what's done.
  const toDo = day.when === 'today' ? day.planned.filter((p) => p.status === 'planned') : [];
  const recentUnrated = !!own && day.when !== 'future' && day.food == null && day.effort == null;
  return (
    <View style={{ gap: 5 }}>
      <DayHead day={day} open />
      {day.weight != null ? (
        <Line
          glyph="⚖️"
          bold
          text={`${day.weight.toFixed(1)} kg${day.weightHabit ? ' · habit only' : day.weightChange ? `  ${day.weightChange < 0 ? '↓' : '↑'}${Math.abs(day.weightChange).toFixed(1)}` : ''}`}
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
      {missed.length ? <Line glyph="⏭️" color={c.warn} text={`Didn’t happen: ${missed.join(', ')}`} /> : null}
      {day.dayTypes.length && (future || !training.length) ? <Line glyph="🗂️" color={c.text2} text={day.dayTypes.join(' + ')} /> : null}
      {day.checklist ? (
        <Line glyph="📋" color={{ good: c.good, mixed: c.warn, off: c.alert, note: c.text2 }[checklistTone(day)]} text={`Checklist: ${checklistDayText(day.checklist)}`} />
      ) : null}
      {!future && (day.eaten ?? 0) > 0 ? (
        <Line glyph="🍽️" color={c.text2} text={`${fmtInt(day.eaten!)}${day.target ? ` / ${fmtInt(day.target)}` : ''} kcal${day.closed ? ' · closed' : ''}`} />
      ) : null}
      {day.reviews.slice(-1).map((r) => (
        <Line
          key="review"
          glyph={r.verdict ? '📣' : r.met ? '☑️' : '💬'}
          bold
          color={r.verdict ? verdictColour(c, r.verdict) : r.met ? { yes: c.good, partly: c.warn, no: c.alert }[r.met] : c.accentText}
          text={reviewLine(r)}
        />
      ))}
      {day.reviews
        .filter((r) => r.comment)
        .slice(-1)
        .map((r) => (
          <Text key="comment" style={{ color: c.text2, fontSize: 13, fontStyle: 'italic' }} numberOfLines={3}>
            “{r.comment}”
          </Text>
        ))}
      {day.messages.length ? (
        <View style={{ gap: 3, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: c.line }}>
          {day.messages.length > 2 ? (
            <Text style={{ color: c.text3, fontSize: 12 }}>{day.messages.length - 2} earlier</Text>
          ) : null}
          {day.messages.slice(-2).map((m, i) => (
            <Text key={i} style={{ color: c.text2, fontSize: 13 }} numberOfLines={2}>
              <Text style={{ color: m.mine ? c.accentText : c.text, fontWeight: '700' }}>{m.mine ? 'You' : m.who.split(' ')[0]}: </Text>
              {m.text}
            </Text>
          ))}
        </View>
      ) : null}
      {day.food || day.effort ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 1 }}>
          {day.food ? <Pill text={`🍽 ${FOOD_LABEL[day.food]}`} tone={moodTone(day.food)} /> : null}
          {day.effort ? <Pill text={`💪 ${EFFORT_LABEL[day.effort]}`} tone={moodTone(day.effort)} /> : null}
        </View>
      ) : recentUnrated ? (
        <Text style={{ color: c.accentText, fontSize: 12.5, fontWeight: '700' }}>How did it go? Rate it below</Text>
      ) : null}
      {future && !training.length && !day.dayTypes.length ? <Text style={{ color: c.text3, fontSize: 12.5 }}>Nothing planned</Text> : null}
      {actions.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
          {actions.map((a, i) => (
            <Pressable
              key={a.label}
              accessibilityRole="button"
              onPress={a.onPress}
              style={({ pressed }) => ({
                height: 34,
                paddingHorizontal: 14,
                borderRadius: Radius.pill,
                justifyContent: 'center',
                backgroundColor: i === 0 ? (pressed ? c.accentPressed : c.accent) : pressed ? c.pressed : c.raised,
              })}>
              <Text style={{ color: i === 0 ? c.onAccent : c.text, fontSize: 13.5, fontWeight: '700' }}>{a.label} ›</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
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

/** One stop on the road: its stretch of road, its marker, and its card beside the road. */
export function JourneyStop({
  item,
  index,
  width,
  todayAt,
  stop,
  onPress,
  expanded = false,
  actions,
  own,
}: {
  item: JourneyItem;
  index: number;
  width: number;
  todayAt: number;
  stop: StopLayout;
  /** Tapping the card: opens or closes a day, or follows a signpost. */
  onPress?: () => void;
  /** A day opened up: everything on it, and its buttons (e.g. "Rate & details"). */
  expanded?: boolean;
  actions?: DayAction[];
  /** Your own road (not a coach's view): an unrated day asks how it went. */
  own?: boolean;
}) {
  const c = useTheme();
  const opensDay = useContext(DaysOpen);
  const part = index < todayAt ? 'past' : index > todayAt ? 'future' : 'today';
  const isToday = item.kind === 'day' && item.day.when === 'today';
  const plain = item.kind === 'month';
  const tint = item.kind === 'phase' ? c.trainingBg : item.kind === 'milestone' ? c.goodBg : plain ? 'transparent' : c.surface;
  const future = item.kind === 'day' && item.day.when === 'future';
  const markerSize = isToday ? 52 : item.kind === 'day' ? 36 : 40;
  return (
    <View style={{ height: stop.height, width }}>
      <RoadSegment width={width} stop={stop} part={part} />
      <View style={{ position: 'absolute', left: stop.x - markerSize / 2, top: stop.y - markerSize / 2 }} pointerEvents="none">
        <Stop item={item} />
      </View>
      <View
        style={{ position: 'absolute', left: stop.card.left, width: stop.card.width, top: stop.card.top - 8, height: stop.card.height + 16, justifyContent: expanded ? 'flex-start' : 'center' }}
        pointerEvents="box-none">
        <Pressable
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityState={item.kind === 'day' && !opensDay ? { expanded } : undefined}
          accessibilityHint={item.kind === 'day' && opensDay ? 'Opens the day' : undefined}
          onPress={onPress}
          disabled={!onPress}
          style={({ pressed }) => ({
            width: '100%',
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
          {item.kind !== 'day' ? (
            <SignCard item={item} />
          ) : expanded ? (
            <DayCard day={item.day} actions={actions} own={own} />
          ) : (
            <CompactDay day={item.day} />
          )}
        </Pressable>
      </View>
    </View>
  );
}
