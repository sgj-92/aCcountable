import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';

import { DemoButton } from '@/components/demo-button';
import { Overline } from '@/components/sheet';
import { Tile, TileValue } from '@/components/tiles';
import { Card, ErrorText, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay } from '@/lib/dates';
import { bestOf, clock, fmtSec, fmtSet, records, summarise, type ExerciseEntry, type ExerciseKind } from '@/lib/workout-logic';
import { exerciseHistory } from '@/lib/workouts';

const CHART_LABEL: Record<ExerciseKind, string> = {
  weight: 'Best estimated 1-rep max each time',
  reps: 'Most reps in a set each time',
  time: 'Longest set each time',
  distance: 'Farthest each time',
};

/** Everything you've logged for one exercise: records, how it's going, and every time you did it. */
export default function ExerciseScreen() {
  const c = useTheme();
  const { name } = useLocalSearchParams<{ name: string }>();
  const { data, error } = useAsync(() => exerciseHistory(name), `exercise:${name}`);

  const header = (
    <Stack.Screen
      options={{
        title: name,
        headerRight: () => <DemoButton name={name} size={28} />,
      }}
    />
  );
  if (!data)
    return (
      <Screen padTop={false}>
        {header}
        {error ? <ErrorText message={error} /> : <Loading />}
      </Screen>
    );

  if (!data.length)
    return (
      <Screen padTop={false}>
        {header}
        <Card style={{ gap: Spacing.sm }}>
          <T variant="headline">Nothing logged yet</T>
          <T variant="footnote">Once you’ve done {name} in a workout, your records and every session show here.</T>
        </Card>
      </Screen>
    );

  const kind = data[0].kind;
  const r = records(data);
  const tiles: { label: string; value: string; unit?: string }[] =
    kind === 'weight'
      ? [
          { label: 'Heaviest', value: r.heaviest != null ? String(r.heaviest) : '–', unit: 'kg' },
          { label: 'Best 1RM (est.)', value: r.bestE1rm != null ? String(Math.round(r.bestE1rm)) : '–', unit: 'kg' },
        ]
      : kind === 'reps'
        ? [{ label: 'Most reps', value: r.mostReps != null ? String(r.mostReps) : '–' }]
        : kind === 'time'
          ? [{ label: 'Longest', value: r.longest != null ? fmtSec(r.longest) : '–' }]
          : [{ label: 'Farthest', value: r.farthest != null ? String(r.farthest) : '–', unit: 'km' }];

  return (
    <Screen padTop={false}>
      {header}
      <Row gap={Spacing.sm}>
        {tiles.map((t) => (
          <Tile key={t.label} overline={t.label}>
            <TileValue value={t.value} unit={t.unit} />
          </Tile>
        ))}
        <Tile overline="Times done">
          <TileValue value={String(data.length)} />
        </Tile>
      </Row>

      {data.length >= 2 ? <Trend entries={data} kind={kind} /> : null}

      <Overline>Every time</Overline>
      {data.map((e, i) => {
        const best = (() => {
          const sets = e.sets.filter((s) => s.done && !s.warmup);
          const top = sets.reduce<(typeof sets)[number] | null>((m, s) => (m == null || (bestOf([s], kind) ?? 0) > (bestOf([m], kind) ?? 0) ? s : m), null);
          return top ? fmtSet(top, kind) : null;
        })();
        return (
          <Pressable
            key={`${e.workoutId}-${i}`}
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/workout', params: { id: e.workoutId } })}
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
            <Card style={{ gap: 4 }}>
              <Row style={{ justifyContent: 'space-between' }} gap={Spacing.sm}>
                <T style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
                  {formatDay(e.date)}
                  {e.title ? ` · ${e.title}` : ''}
                </T>
                {best ? (
                  <T variant="footnote" color={c.accentText} numberOfLines={1} style={{ flexShrink: 0 }}>
                    Top {best}
                  </T>
                ) : null}
              </Row>
              <T variant="footnote">{summarise(e.sets, e.kind)}</T>
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}

function Trend({ entries, kind }: { entries: ExerciseEntry[]; kind: ExerciseKind }) {
  const c = useTheme();
  const [width, setWidth] = useState(0);
  const points = entries
    .slice(0, 24)
    .reverse()
    .map((e) => ({ date: e.date, v: bestOf(e.sets, kind) }))
    .filter((p): p is { date: string; v: number } => p.v != null);
  if (points.length < 2) return null;
  const lo = Math.min(...points.map((p) => p.v));
  const hi = Math.max(...points.map((p) => p.v));
  const H = 120;
  const pad = 8;
  const x = (i: number) => pad + (i * (width - pad * 2)) / (points.length - 1);
  const y = (v: number) => (hi === lo ? H / 2 : pad + (1 - (v - lo) / (hi - lo)) * (H - pad * 2));
  const fmtV = (v: number) => (kind === 'time' ? clock(v) : kind === 'weight' ? `${Math.round(v)} kg` : kind === 'distance' ? `${v} km` : String(v));
  const first = points[0];
  const last = points[points.length - 1];
  const change = last.v - first.v;

  return (
    <Card style={{ gap: Spacing.sm }}>
      <T variant="footnote">{CHART_LABEL[kind]}</T>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: H }}>
        {width ? (
          <Svg width={width} height={H}>
            <Polyline points={points.map((p, i) => `${x(i)},${y(p.v)}`).join(' ')} fill="none" stroke={c.accentLine} strokeWidth={2.5} strokeLinejoin="round" />
            {points.map((p, i) => (
              <Circle key={i} cx={x(i)} cy={y(p.v)} r={i === points.length - 1 ? 4.5 : 3} fill={i === points.length - 1 ? c.accentLine : c.surface} stroke={c.accentLine} strokeWidth={2} />
            ))}
          </Svg>
        ) : null}
      </View>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="caption" color={c.text2}>
          {formatDay(first.date)} · {fmtV(first.v)}
        </T>
        <T variant="caption" color={change > 0 ? c.good : c.text2}>
          {formatDay(last.date)} · {fmtV(last.v)}
          {change > 0 ? ` (+${kind === 'time' ? clock(change) : Math.round(change * 10) / 10})` : ''}
        </T>
      </Row>
    </Card>
  );
}
