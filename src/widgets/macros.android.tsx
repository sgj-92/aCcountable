// The "Macros" home-screen widget on Android (Jetpack Compose / Glance through Expo UI).
// The layout runs in the widget's own runtime: everything it uses is declared inside it.
import { Box, Column, LinearProgressIndicator, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, height, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import { EMPTY_MACROS, WIDGETS, type MacroWidgetHandle, type MacroWidgetProps } from './types';

const Macros = (props: MacroWidgetProps, environment: WidgetEnvironment) => {
  'widget';
  const dark = environment.colorScheme === 'dark';
  const c = dark
    ? { bg: '#161814', text: '#F2F4EC', text2: '#A9AD9F', track: '#2C2F29', kcal: '#5B82F0', protein: '#FF7BAC', fat: '#FFC94D', carbs: '#55C2FF' }
    : { bg: '#FFFFFF', text: '#11130E', text2: '#55594E', track: '#E2E4DB', kcal: '#4169E1', protein: '#C92F6B', fat: '#9A6400', carbs: '#0B73B0' };
  // Each bar's track: a pale version of its colour (over the widget's background).
  const pale = dark
    ? { kcal: '#232B45', protein: '#3A2530', fat: '#3A3322', carbs: '#1E3340' }
    : { kcal: '#D3DCF8', protein: '#F3D2DF', fat: '#EFE2C9', carbs: '#CBE1EE' };

  // A new day since the app last updated the widget: nothing eaten yet, targets not known.
  const d = new Date();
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

  // Label on the left and value on the right of one full-width line (two rows laid over each
  // other, as Android widgets can't stretch a spacer).
  const line = (label: string, value: string, size: number) => (
    <Box modifiers={[fillMaxWidth()]}>
      <Row horizontalAlignment="start" modifiers={[fillMaxWidth()]}>
        <Text color={c.text2} maxLines={1} style={{ fontSize: 11 }}>
          {label}
        </Text>
      </Row>
      <Row horizontalAlignment="end" modifiers={[fillMaxWidth()]}>
        <Text color={c.text} maxLines={1} style={{ fontSize: size, fontWeight: 'bold' }}>
          {value}
        </Text>
      </Row>
    </Box>
  );

  // ── "Today": calories left, the day's training, water, and the day of the training plan ──
  if (props.mode === 'today') {
    const water = dark ? { color: '#3FD0C9', track: '#1B3533' } : { color: '#0E8A84', track: '#CDEDEB' };
    const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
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
    const over = known && left < 0;
    const training = fresh ? [] : (props.training ?? '').split('\n').filter((t) => t);
    const waterTarget = props.waterTarget || 2500;
    const waterMl = fresh ? 0 : (props.waterMl ?? 0);
    const lit = (ml: number) => (ml < 1000 ? `${Math.round(ml)} ml` : `${(Math.round(ml / 50) * 50) / 1000} L`);
    return (
      <Column verticalArrangement="spaceEvenly" modifiers={[fillMaxSize(), background(c.bg), cornerRadius(22), paddingAll(14)]}>
        <Text color={c.kcal} maxLines={1} style={{ fontSize: 11, fontWeight: 'bold' }}>
          {planLine || `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`}
        </Text>
        <Row modifiers={[fillMaxWidth()]}>
          <Text color={over ? '#E5484D' : c.text} maxLines={1} style={{ fontSize: 24, fontWeight: 'bold' }}>
            {known ? num(Math.abs(left)) : '–'}
          </Text>
          <Text color={c.text2} maxLines={1} style={{ fontSize: 12 }}>
            {over ? '  kcal over' : '  kcal left'}
          </Text>
        </Row>
        <LinearProgressIndicator
          progress={known ? Math.min(1, props.kcal / props.kcalTarget) : 0}
          color={over ? '#E5484D' : c.kcal}
          trackColor={pale.kcal}
          modifiers={[fillMaxWidth(), height(8), cornerRadius(4)]}
        />
        <Text color={c.text2} maxLines={1} style={{ fontSize: 10 }}>
          TRAINING
        </Text>
        <Text color={training.length ? c.text : c.text2} maxLines={2} style={{ fontSize: 13, fontWeight: 'bold' }}>
          {training.length ? training.slice(0, 2).join('\n') : fresh ? 'Open aCcountable to update' : 'Rest day'}
        </Text>
        {line('WATER', `${lit(waterMl)} / ${lit(waterTarget)}`, 12)}
        <LinearProgressIndicator
          progress={Math.min(1, waterMl / waterTarget)}
          color={water.color}
          trackColor={water.track}
          modifiers={[fillMaxWidth(), height(6), cornerRadius(3)]}
        />
      </Column>
    );
  }

  // ── "Checklist": today's items from coaches (ticked off in the app) ──
  if (props.mode === 'checklist') {
    const items = fresh ? [] : (props.checklist ?? []);
    const done = items.filter((i) => i.d).length;
    const shown = items.slice(0, 5);
    const more = items.length - shown.length;
    return (
      <Column modifiers={[fillMaxSize(), background(c.bg), cornerRadius(22), paddingAll(14)]}>
        {line('CHECKLIST', items.length ? `${done} of ${items.length}` : '', 13)}
        <Spacer modifiers={[height(6)]} />
        {shown.length ? (
          shown.map((i) => (
            <Row key={i.k} modifiers={[fillMaxWidth(), height(22)]}>
              <Text color={i.d ? '#2EA043' : c.text2} maxLines={1} style={{ fontSize: 14, fontWeight: 'bold' }}>
                {i.d ? '✓  ' : '○  '}
              </Text>
              <Text color={i.d ? c.text2 : c.text} maxLines={1} style={{ fontSize: 13 }}>
                {i.t}
              </Text>
            </Row>
          ))
        ) : (
          <Text color={c.text2} maxLines={2} style={{ fontSize: 13 }}>
            {fresh ? 'Open aCcountable to update' : 'No checklist yet'}
          </Text>
        )}
        {more > 0 ? (
          <Text color={c.text2} maxLines={1} style={{ fontSize: 11 }}>
            {`+${more} more in the app`}
          </Text>
        ) : null}
      </Column>
    );
  }

  return (
    <Column
      verticalArrangement="spaceEvenly"
      modifiers={[fillMaxSize(), background(c.bg), cornerRadius(22), paddingAll(14)]}>
      {rows.map((r) => {
        return (
          <Column key={r.label} modifiers={[fillMaxWidth()]}>
            {/* Android widgets can't stretch a spacer, so the label and the numbers are two
                full-width rows laid over each other: one aligned left, one right. */}
            <Box modifiers={[fillMaxWidth()]}>
              <Row horizontalAlignment="start" modifiers={[fillMaxWidth()]}>
                <Text color={c.text2} maxLines={1} style={{ fontSize: 11 }}>
                  {r.label}
                </Text>
              </Row>
              <Row horizontalAlignment="end" modifiers={[fillMaxWidth()]}>
                <Text color={c.text} maxLines={1} style={{ fontSize: 14, fontWeight: 'bold' }}>
                  {r.target ? `${num(r.value)} / ${num(r.target)}` : '– / –'}
                </Text>
              </Row>
            </Box>
            <Spacer modifiers={[height(4)]} />
            <LinearProgressIndicator
              progress={r.target ? Math.min(1, r.value / r.target) : 0}
              color={r.color}
              trackColor={r.track}
              modifiers={[fillMaxWidth(), height(10), cornerRadius(5)]}
            />
          </Column>
        );
      })}
    </Column>
  );
};

// Three widgets (Macros, Today, Checklist), one layout: each is told which view it shows.
const widgets = WIDGETS.map((w) => ({ mode: w.mode, widget: createWidget<MacroWidgetProps>(w.name, Macros, { ...EMPTY_MACROS, mode: w.mode }) }));

const MacroWidget: MacroWidgetHandle = {
  show(props) {
    for (const { mode, widget } of widgets) widget.updateSnapshot({ ...props, mode });
  },
};
export default MacroWidget;
