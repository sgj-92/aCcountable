import { Pressable, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Overline } from '@/components/sheet';
import { Card, fmt, ProgressBar, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, parseISODate } from '@/lib/dates';
import {
  displayName,
  eatenTotals,
  initials,
  mealLines,
  memberStatus,
  pickColor,
  sessionMinutes,
  sessionTitle,
  signedKg,
  STATUS_LABEL,
  stepsWeek,
  weightSummary,
} from '@/lib/group-logic';
import type { BoardMember } from '@/lib/groups';
import { resolveSlots } from '@/lib/meals';
import { formatClock } from '@/lib/fasting';

export function Avatar({ id, name, size = 40 }: { id: string; name: string | null; size?: number }) {
  const c = useTheme();
  const bg = pickColor(id, [c.accent, c.protein, c.carbs, c.fat, c.training, c.info, c.good]);
  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <T color="#FFFFFF" style={{ fontSize: size * 0.4, lineHeight: size * 0.5, fontWeight: '700' }}>
        {initials(name)}
      </T>
    </View>
  );
}

/** Seven small bars, the last (the day shown) in full colour. */
function StepBars({ days }: { days: { date: string; steps: number }[] }) {
  const c = useTheme();
  const max = Math.max(10000, ...days.map((d) => d.steps));
  return (
    <Row gap={3} style={{ alignItems: 'flex-end', height: 26 }}>
      {days.map((d, i) => (
        <View
          key={d.date}
          style={{
            flex: 1,
            height: Math.max(2, (d.steps / max) * 26),
            borderRadius: 2,
            backgroundColor: i === days.length - 1 ? c.good : c.track,
          }}
        />
      ))}
    </Row>
  );
}

/** Weigh-ins as a thin line, the latest as a dot. */
function Sparkline({ points, width = 110, height = 26 }: { points: { date: string; kg: number }[]; width?: number; height?: number }) {
  const c = useTheme();
  if (points.length < 2) return <View style={{ height }} />;
  const xs = points.map((p) => parseISODate(p.date).getTime());
  const x0 = xs[0];
  const x1 = Math.max(x0 + 1, xs[xs.length - 1]);
  const lo = Math.min(...points.map((p) => p.kg)) - 0.2;
  const hi = Math.max(...points.map((p) => p.kg)) + 0.2;
  const px = (t: number) => 3 + ((t - x0) / (x1 - x0)) * (width - 6);
  const py = (v: number) => 3 + (1 - (v - lo) / (hi - lo)) * (height - 6);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${px(xs[i]).toFixed(1)} ${py(p.kg).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={c.accentLine} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={px(xs[xs.length - 1])} cy={py(last.kg)} r={3} fill={c.accentLine} />
    </Svg>
  );
}

function StatusPill({ m }: { m: BoardMember }) {
  const c = useTheme();
  const status = memberStatus(m);
  const tone =
    status === 'closed' ? { bg: c.goodBg, fg: c.good } : status === 'logging' || status === 'diary' ? { bg: c.accentBg, fg: c.accentText } : { bg: c.raised, fg: c.text2 };
  return (
    <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: tone.bg, justifyContent: 'center' }}>
      <T color={tone.fg} style={{ fontSize: 12, lineHeight: 15, fontWeight: '700' }}>
        {STATUS_LABEL[status]}
      </T>
    </View>
  );
}

/** One member's day at a glance: food, training, steps and weight. Tap for the whole day. */
export function MemberCard({
  m,
  date,
  onOpen,
  onCheer,
}: {
  m: BoardMember;
  date: string;
  onOpen: () => void;
  onCheer?: () => void;
}) {
  const c = useTheme();
  const name = displayName(m);
  const slots = resolveSlots(m.mealSlots);
  const meals = mealLines(m, slots);
  const eaten = eatenTotals(m);
  const sessions = m.sessions.filter((s) => s.date === date);
  const steps = stepsWeek(m, date);
  const stepsToday = steps[steps.length - 1].steps;
  const weight = weightSummary(m);
  const logged = m.loggedDays.length;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}. ${STATUS_LABEL[memberStatus(m)]}. Open their day`}
      onPress={onOpen}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
      <Card style={{ gap: Spacing.md }}>
        <Row gap={Spacing.md}>
          <Avatar id={m.id} name={m.you ? m.name || 'You' : m.name} />
          <View style={{ flex: 1, gap: 2 }}>
            <Row gap={6}>
              <T variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>
                {name}
              </T>
              <StatusPill m={m} />
            </Row>
            <T variant="footnote">
              {m.hidden
                ? `Shares from ${formatDay(m.visibleFrom!)}`
                : `Logged ${logged} of the last 7 days`}
            </T>
          </View>
          {onCheer ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={m.cheers.mine ? `Take back your high five for ${name}` : `High five ${name}`}
              accessibilityState={{ selected: m.cheers.mine }}
              onPress={onCheer}
              hitSlop={6}
              style={({ pressed }) => ({
                minWidth: 44,
                height: 36,
                paddingHorizontal: 10,
                borderRadius: 18,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                backgroundColor: m.cheers.mine ? c.accent : pressed ? c.pressed : c.raised,
              })}>
              <Icon name="hand" size={18} color={m.cheers.mine ? c.onAccent : c.text2} />
              {m.cheers.count ? (
                <T color={m.cheers.mine ? c.onAccent : c.text2} style={{ fontSize: 13, lineHeight: 16, fontWeight: '700' }}>
                  {m.cheers.count}
                </T>
              ) : null}
            </PressableScale>
          ) : m.cheers.count ? (
            <Row gap={4}>
              <Icon name="hand" size={16} color={c.accentText} />
              <T color={c.accentText} style={{ fontSize: 13, fontWeight: '700' }}>
                {m.cheers.count}
              </T>
            </Row>
          ) : null}
        </Row>

        {m.hidden ? null : (
          <>
            <View style={{ gap: 6 }}>
              <Row style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <T style={{ fontVariant: ['tabular-nums'] }}>
                  <T style={{ fontWeight: '700' }}>{fmt(eaten.kcal)}</T>
                  {m.target ? ` / ${fmt(m.target.kcal)} kcal` : ' kcal'}
                </T>
                <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                  {fmt(eaten.protein)}
                  {m.target ? ` / ${fmt(m.target.protein_g)}` : ''} g protein
                </T>
              </Row>
              {m.target ? <ProgressBar value={eaten.kcal} max={m.target.kcal} /> : null}
            </View>

            {meals.length ? (
              <View style={{ gap: 8 }}>
                {meals.map((l) => (
                  <View key={l.key} style={{ gap: 1 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <T style={{ fontWeight: '600', fontSize: 15 }}>{l.label}</T>
                      <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                        {l.kcal > 0 ? `${fmt(l.kcal)} kcal` : ''}
                      </T>
                    </Row>
                    <T variant="footnote" numberOfLines={2}>
                      {l.names.join(', ')}
                    </T>
                  </View>
                ))}
              </View>
            ) : null}
            {m.note ? (
              <View style={{ gap: 2 }}>
                <Overline>As written</Overline>
                <T variant="footnote" numberOfLines={4}>
                  {m.note}
                </T>
              </View>
            ) : null}

            {sessions.length || m.planned.length ? (
              <Row gap={6} style={{ flexWrap: 'wrap' }}>
                {sessions.map((s, i) => (
                  <View
                    key={`s${i}`}
                    style={{ paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: c.trainingBg, justifyContent: 'center' }}>
                    <T color={c.training} style={{ fontSize: 13, lineHeight: 16, fontWeight: '700' }}>
                      {sessionTitle(s)} · {sessionMinutes(s)}′
                      {s.start_time ? ` · ${formatClock(Number(s.start_time.slice(0, 2)) * 60 + Number(s.start_time.slice(3, 5)))}` : ''}
                    </T>
                  </View>
                ))}
                {m.planned
                  .filter((p) => p.status === 'planned')
                  .map((p, i) => (
                    <View
                      key={`p${i}`}
                      style={{
                        paddingHorizontal: 10,
                        height: 28,
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderStyle: 'dashed',
                        borderColor: c.training,
                        justifyContent: 'center',
                      }}>
                      <T color={c.training} style={{ fontSize: 13, lineHeight: 16, fontWeight: '600' }}>
                        Planned · {p.title} {p.duration_min}′
                      </T>
                    </View>
                  ))}
              </Row>
            ) : null}

            <Row gap={Spacing.md} style={{ alignItems: 'stretch' }}>
              <View style={{ flex: 1, gap: 4, backgroundColor: c.raised, borderRadius: 14, padding: 10 }}>
                <Overline color={c.good}>Steps</Overline>
                <T style={{ fontWeight: '700', fontSize: 17, fontVariant: ['tabular-nums'] }}>{stepsToday ? fmt(stepsToday) : '—'}</T>
                <StepBars days={steps} />
              </View>
              <View style={{ flex: 1, gap: 4, backgroundColor: c.raised, borderRadius: 14, padding: 10 }}>
                <Overline>Weight</Overline>
                {weight ? (
                  <>
                    <T style={{ fontWeight: '700', fontSize: 17, fontVariant: ['tabular-nums'] }}>
                      {weight.latest.kg.toFixed(1)} kg
                      {weight.change ? (
                        <T variant="footnote" style={{ fontWeight: '600' }}>
                          {'  '}
                          {signedKg(weight.change.kg)}
                        </T>
                      ) : null}
                    </T>
                    <Sparkline points={weight.points} />
                  </>
                ) : (
                  <T variant="footnote">No weigh-ins yet</T>
                )}
              </View>
            </Row>
          </>
        )}
      </Card>
    </Pressable>
  );
}
