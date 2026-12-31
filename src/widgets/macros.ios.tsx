// The "Macros" home-screen and Lock Screen widget on iOS (SwiftUI through Expo UI).
// The layout runs in the widget's own runtime: everything it uses is declared inside it.
import { Button, HStack, Image, ProgressView, Rectangle, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  buttonStyle,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  progressViewStyle,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import { applyWidgetTicks } from '@/lib/widget-checks';

import { EMPTY_MACROS, WIDGETS, type MacroWidgetHandle, type MacroWidgetProps } from './types';

const Macros = (props: MacroWidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const c = dark
    ? { bg: '#161814', text: '#F2F4EC', text2: '#A9AD9F', kcal: '#5B82F0', protein: '#FF7BAC', fat: '#FFC94D', carbs: '#55C2FF' }
    : { bg: '#FFFFFF', text: '#11130E', text2: '#55594E', kcal: '#4169E1', protein: '#C92F6B', fat: '#9A6400', carbs: '#0B73B0' };
  // Each bar's track: a pale version of its colour (over the widget's background).
  const pale = dark
    ? { kcal: '#232B45', protein: '#3A2530', fat: '#3A3322', carbs: '#1E3340' }
    : { kcal: '#D3DCF8', protein: '#F3D2DF', fat: '#EFE2C9', carbs: '#CBE1EE' };

  // A new day since the app last updated the widget: nothing eaten yet, targets not known.
  const d = environment.date ?? new Date();
  const pad = (n: number) => (n < 10 ? '0' : '') + n;
  const todayKey = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fresh = props.date !== todayKey;
  const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  const rows = [
    { label: 'KCAL', value: fresh ? 0 : props.kcal, target: fresh ? 0 : props.kcalTarget, color: c.kcal, track: pale.kcal },
    { label: 'PROTEIN', value: fresh ? 0 : props.protein, target: fresh ? 0 : props.proteinTarget, color: c.protein, track: pale.protein },
    { label: 'FAT', value: fresh ? 0 : props.fat, target: fresh ? 0 : props.fatTarget, color: c.fat, track: pale.fat },
    { label: 'CARBS', value: fresh ? 0 : props.carbs, target: fresh ? 0 : props.carbsTarget, color: c.carbs, track: pale.carbs },
  ];
  // A thick rounded bar: 40 equal slices, as many filled as the share of the target reached
  // (a widget can't measure its width, so the fill is made of equal-width pieces instead).
  const SLICES = 40;
  const slices = Array.from({ length: SLICES }, (_, i) => i);

  // A bar of `slices` equal pieces, as many filled as the share reached.
  const bar = (value: number, target: number, color: string, track: string, h: number) => {
    const filled = target ? Math.round(Math.min(1, value / target) * SLICES) : 0;
    return (
      <HStack spacing={0} modifiers={[frame({ height: h }), clipShape('capsule')]}>
        {slices.map((i) => (
          <Rectangle key={i} modifiers={[foregroundStyle(i < filled ? color : track), frame({ maxWidth: 1000, maxHeight: 1000 })]} />
        ))}
      </HStack>
    );
  };

  // ── "Today": calories left, the day's training, water, and the day of the training plan ──
  if (props.mode === 'today') {
    const water = { color: dark ? '#3FD0C9' : '#0E8A84', track: dark ? '#1B3533' : '#CDEDEB' };
    const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const dateLine = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    // The plan's day, counted from its start (so it's right after midnight too).
    let planLine = '';
    if (props.planStart && props.planWeeks) {
      // (No destructuring: the widget runtime has no helpers for it.)
      const parts = props.planStart.split('-');
      const start = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime();
      const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const day = Math.round((day0 - start) / 86400000) + 1;
      if (day >= 1 && day <= props.planWeeks * 7) planLine = `Week ${Math.ceil(day / 7)} of ${props.planWeeks} · Day ${day}`;
    }
    const known = !fresh && props.kcalTarget > 0;
    const left = props.kcalTarget - props.kcal;
    const kcalText = known ? num(Math.abs(left)) : '–';
    const kcalLabel = known && left < 0 ? 'kcal over' : 'kcal left';
    const training = fresh ? [] : (props.training ?? '').split('\n').filter((t) => t);
    const trainingNote = fresh ? 'Open aCcountable to update' : 'Rest day';
    const waterTarget = props.waterTarget || 2500;
    const waterMl = fresh ? 0 : (props.waterMl ?? 0);
    const lit = (ml: number) => (ml < 1000 ? `${Math.round(ml)} ml` : `${(Math.round(ml / 50) * 50) / 1000} L`);
    const waterText = `${lit(waterMl)} / ${lit(waterTarget)}`;

    if (environment.widgetFamily === 'accessoryRectangular') {
      return (
        <VStack alignment="leading" spacing={1} modifiers={[containerBackground('clear', 'widget')]}>
          <Text modifiers={[font({ size: 15, weight: 'bold' }), monospacedDigit(), lineLimit(1)]}>{`${kcalText} ${kcalLabel}`}</Text>
          <Text modifiers={[font({ size: 12, weight: 'medium' }), lineLimit(1)]}>{training[0] ?? trainingNote}</Text>
          <Text modifiers={[font({ size: 12, weight: 'medium' }), monospacedDigit(), lineLimit(1)]}>{`Water ${waterText}`}</Text>
        </VStack>
      );
    }

    const medium = environment.widgetFamily === 'systemMedium';
    const header = (
      <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(c.kcal), lineLimit(1), minimumScaleFactor(0.7)]}>
        {planLine || dateLine}
      </Text>
    );
    const kcalBlock = (
      <VStack alignment="leading" spacing={4}>
        <HStack alignment="firstTextBaseline" spacing={4}>
          <Text modifiers={[font({ size: medium ? 30 : 26, weight: 'bold' }), monospacedDigit(), foregroundStyle(known && left < 0 ? '#E5484D' : c.text), lineLimit(1), minimumScaleFactor(0.6)]}>
            {kcalText}
          </Text>
          <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(c.text2), lineLimit(1)]}>{kcalLabel}</Text>
        </HStack>
        {bar(known ? props.kcal : 0, known ? props.kcalTarget : 0, known && left < 0 ? '#E5484D' : c.kcal, pale.kcal, 8)}
      </VStack>
    );
    const trainingBlock = (lines: number) => (
      <VStack alignment="leading" spacing={2}>
        <Text modifiers={[font({ size: 10, weight: 'semibold' }), foregroundStyle(c.text2)]}>TRAINING</Text>
        {training.length ? (
          training.slice(0, lines).map((t, i) => (
            <Text key={i} modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(c.text), lineLimit(1), minimumScaleFactor(0.8)]}>
              {i === lines - 1 && training.length > lines ? `${t} +${training.length - lines}` : t}
            </Text>
          ))
        ) : (
          <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(c.text2), lineLimit(1), minimumScaleFactor(0.8)]}>{trainingNote}</Text>
        )}
      </VStack>
    );
    const waterBlock = (
      <VStack alignment="leading" spacing={3}>
        <HStack spacing={4}>
          <Text modifiers={[font({ size: 10, weight: 'semibold' }), foregroundStyle(c.text2)]}>WATER</Text>
          <Spacer minLength={2} />
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), monospacedDigit(), foregroundStyle(c.text), lineLimit(1), minimumScaleFactor(0.7)]}>
            {waterText}
          </Text>
        </HStack>
        {bar(waterMl, waterTarget, water.color, water.track, 6)}
      </VStack>
    );

    if (medium) {
      return (
        <HStack alignment="top" spacing={16} modifiers={[containerBackground(c.bg, 'widget')]}>
          <VStack alignment="leading" spacing={6}>
            {header}
            {kcalBlock}
            <Text modifiers={[font({ size: 11, weight: 'medium' }), monospacedDigit(), foregroundStyle(c.text2), lineLimit(1), minimumScaleFactor(0.7)]}>
              {fresh ? ' ' : `P ${num(props.protein)}/${num(props.proteinTarget)} · F ${num(props.fat)} · C ${num(props.carbs)}`}
            </Text>
            <Spacer minLength={0} />
          </VStack>
          <VStack alignment="leading" spacing={8}>
            {trainingBlock(3)}
            <Spacer minLength={0} />
            {waterBlock}
          </VStack>
        </HStack>
      );
    }
    return (
      <VStack alignment="leading" spacing={6} modifiers={[containerBackground(c.bg, 'widget')]}>
        {header}
        {kcalBlock}
        {trainingBlock(1)}
        <Spacer minLength={0} />
        {waterBlock}
      </VStack>
    );
  }

  // ── "Checklist": today's items from coaches, ticked off right here (iOS 17+) ──
  if (props.mode === 'checklist') {
    const items = fresh ? [] : (props.checklist ?? []);
    const done = items.filter((i) => i.d).length;
    const count = items.length ? `${done} of ${items.length}` : '';
    // A tap flips the item and remembers it for the app to save when it next opens.
    const toggle = (k: string) => {
      const next = [];
      let to = false;
      for (let n = 0; n < items.length; n++) {
        const i = items[n];
        if (i.k === k) {
          to = !i.d;
          next.push({ k: i.k, t: i.t, d: to });
        } else next.push(i);
      }
      return { checklist: next, queued: (props.queued ?? []).concat([k + '|' + (to ? '1' : '0')]) };
    };
    const note = fresh ? 'Open aCcountable to update' : 'No checklist yet';

    if (environment.widgetFamily === 'accessoryRectangular') {
      const nextUp = items.filter((i) => !i.d)[0];
      return (
        <VStack alignment="leading" spacing={1} modifiers={[containerBackground('clear', 'widget')]}>
          <Text modifiers={[font({ size: 15, weight: 'bold' }), monospacedDigit(), lineLimit(1)]}>{count ? `Checklist ${count}` : 'Checklist'}</Text>
          <Text modifiers={[font({ size: 12, weight: 'medium' }), lineLimit(2)]}>
            {items.length ? (nextUp ? nextUp.t : 'All done today') : note}
          </Text>
        </VStack>
      );
    }

    const medium = environment.widgetFamily === 'systemMedium';
    const shown = items.slice(0, 4);
    const more = items.length - shown.length;
    return (
      <VStack alignment="leading" spacing={medium ? 5 : 4} modifiers={[containerBackground(c.bg, 'widget')]}>
        <HStack spacing={4}>
          <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(c.kcal), lineLimit(1)]}>CHECKLIST</Text>
          <Spacer minLength={2} />
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), monospacedDigit(), foregroundStyle(done && done === items.length ? '#2EA043' : c.text2), lineLimit(1)]}>
            {count}
          </Text>
        </HStack>
        {shown.length ? (
          shown.map((i) => (
            <Button key={i.k} target={i.k} onPress={(() => toggle(i.k)) as unknown as () => void} modifiers={[buttonStyle('plain')]}>
              <HStack spacing={6}>
                <Image systemName={i.d ? 'checkmark.circle.fill' : 'circle'} size={medium ? 17 : 15} color={i.d ? '#2EA043' : c.text2} />
                <Text
                  modifiers={[
                    font({ size: medium ? 14 : 13, weight: 'medium' }),
                    foregroundStyle(i.d ? c.text2 : c.text),
                    lineLimit(1),
                    minimumScaleFactor(0.8),
                  ]}>
                  {i.t}
                </Text>
                <Spacer minLength={0} />
              </HStack>
            </Button>
          ))
        ) : (
          <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle(c.text2), lineLimit(2)]}>{note}</Text>
        )}
        {more > 0 ? <Text modifiers={[font({ size: 11, weight: 'medium' }), foregroundStyle(c.text2)]}>{`+${more} more in the app`}</Text> : null}
        <Spacer minLength={0} />
      </VStack>
    );
  }

  // Lock Screen: one line of calories, one of macros, in the system's tint.
  if (environment.widgetFamily === 'accessoryRectangular') {
    const k = rows[0];
    return (
      <VStack alignment="leading" spacing={1} modifiers={[containerBackground('clear', 'widget')]}>
        <Text modifiers={[font({ size: 15, weight: 'bold' }), monospacedDigit()]}>
          {k.target ? `${num(k.value)} / ${num(k.target)}` : '–'} kcal
        </Text>
        <ProgressView value={k.target ? Math.min(1, k.value / k.target) : 0} modifiers={[progressViewStyle('linear')]} />
        <Text modifiers={[font({ size: 12, weight: 'medium' }), monospacedDigit()]}>
          {`P ${num(rows[1].value)} · F ${num(rows[2].value)} · C ${num(rows[3].value)}`}
        </Text>
      </VStack>
    );
  }

  const medium = environment.widgetFamily === 'systemMedium';
  return (
    <VStack alignment="leading" spacing={medium ? 7 : 6} modifiers={[containerBackground(c.bg, 'widget')]}>
      {rows.map((r) => {
        const filled = r.target ? Math.round(Math.min(1, r.value / r.target) * SLICES) : 0;
        return (
          <VStack key={r.label} alignment="leading" spacing={5}>
            <HStack spacing={6}>
              <Text modifiers={[font({ size: medium ? 14 : 12, weight: 'medium' }), foregroundStyle(c.text2), lineLimit(1)]}>
                {r.label}
              </Text>
              <Spacer minLength={2} />
              <Text
                modifiers={[
                  font({ size: medium ? 17 : 15, weight: 'semibold' }),
                  monospacedDigit(),
                  foregroundStyle(c.text),
                  lineLimit(1),
                  minimumScaleFactor(0.6),
                ]}>
                {r.target ? `${num(r.value)} / ${num(r.target)}` : '– / –'}
              </Text>
            </HStack>
            <HStack spacing={0} modifiers={[frame({ height: medium ? 12 : 11 }), clipShape('capsule')]}>
              {slices.map((i) => (
                <Rectangle
                  key={i}
                  modifiers={[
                    foregroundStyle(i < filled ? r.color : r.track),
                    frame({ maxWidth: 1000, maxHeight: 1000 }),
                  ]}
                />
              ))}
            </HStack>
          </VStack>
        );
      })}
    </VStack>
  );
};

// Three widgets (Macros, Today, Checklist), one layout: each is told which view it shows.
const widgets = WIDGETS.map((w) => ({ mode: w.mode, widget: createWidget<MacroWidgetProps>(w.name, Macros, { ...EMPTY_MACROS, mode: w.mode }) }));

const MacroWidget: MacroWidgetHandle = {
  show(props) {
    // Today's numbers now; at midnight the same props, which the layout shows as a fresh day.
    const put = (p: MacroWidgetProps) => {
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      for (const { mode, widget } of widgets) {
        const q = { ...p, mode };
        widget.updateTimeline([
          { date: new Date(), props: q },
          { date: midnight, props: q },
        ]);
      }
    };
    // First collect anything ticked on a widget since the last update, so it isn't lost.
    Promise.all(widgets.map(({ widget }) => widget.getTimeline().catch(() => [])))
      .then((timelines) => {
        const ops = timelines.flat().flatMap((e) => (e.props as MacroWidgetProps).queued ?? []);
        if (ops.length) MacroWidget.onTicks?.(ops);
        put({ ...props, queued: [], checklist: applyWidgetTicks(props.checklist ?? [], ops) });
      })
      .catch(() => put(props));
  },
};
export default MacroWidget;
