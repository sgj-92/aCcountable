import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Field, Row, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  checklistSummary,
  dayChecklist,
  metAim,
  newItemId,
  weekDates,
  type Cadence,
  type ChecklistItem,
  type ChecklistTick,
  type CoachChecklist,
  type DayItem,
} from '@/lib/checklist-logic';
import { checklistsFor, saveChecklist, setTick, ticksFor } from '@/lib/coach';

/**
 * The checklists on someone's diary and their ticks for a day (and its week). Reloads whenever
 * the screen is shown; ticking is applied straight away and saved behind it.
 */
export function useDayChecklist(ownerId: string, date: string) {
  const [lists, setLists] = useState<CoachChecklist[]>([]);
  const [ticks, setTicks] = useState<ChecklistTick[]>([]);
  const load = useCallback(() => {
    if (!ownerId) return;
    // The whole week, to count "some days" items (a weekly item's tick is on the Monday).
    Promise.all([checklistsFor(ownerId), ticksFor(ownerId, weekDates(date))]).then(
      ([l, t]) => {
        setLists(l);
        setTicks(t);
      },
      () => {},
    );
  }, [ownerId, date]);
  useFocusEffect(load);

  const toggle = (d: DayItem) => {
    const key = (t: ChecklistTick) => t.coach_id === d.coachId && t.item_id === d.item.id && t.period === d.period;
    setTicks((all) => (d.done ? all.filter((t) => !key(t)) : [...all, { coach_id: d.coachId, item_id: d.item.id, period: d.period }]));
    setTick(ownerId, d.coachId, d.item.id, d.period, !d.done).catch(load);
  };
  return { lists, items: dayChecklist(lists, ticks, date), toggle, reload: load };
}

function TickRow({ d, onToggle }: { d: DayItem; onToggle?: () => void }) {
  const c = useTheme();
  // "Some days": how the week's going, under the title.
  const week = d.item.cadence === 'days' ? `${d.weekDone ?? 0} of ${d.perWeek} days this week${metAim(d) ? ' · done' : ''}` : null;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: d.done, disabled: !onToggle }}
      disabled={!onToggle}
      onPress={onToggle}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 40, opacity: pressed ? 0.6 : 1 })}>
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          borderWidth: 2,
          borderColor: d.done ? c.good : c.text3,
          backgroundColor: d.done ? c.good : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        {d.done ? <Icon name="check" size={14} color={c.bg} strokeWidth={3} /> : null}
      </View>
      <View style={{ flexShrink: 1 }}>
        <T style={{ textDecorationLine: d.done ? 'line-through' : 'none' }} color={d.done ? c.text2 : c.text}>
          {d.item.title}
        </T>
        {week ? (
          <T variant="footnote" color={metAim(d) ? c.good : c.text2}>
            {week}
          </T>
        ) : null}
      </View>
    </Pressable>
  );
}

function Expectations({ text }: { text: string }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const long = text.length > 160 || text.split('\n').length > 3;
  return (
    <View style={{ gap: 4 }}>
      <T variant="footnote" style={{ fontWeight: '600' }}>
        Expectations
      </T>
      <T numberOfLines={open || !long ? undefined : 3}>{text}</T>
      {long ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setOpen(!open)}>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
            {open ? 'Less' : 'More'}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Today: each coach's expectations and checklist, ticked off for the day and week. */
export function ChecklistCard({ lists, items, onToggle, isToday }: { lists: CoachChecklist[]; items: DayItem[]; onToggle: (d: DayItem) => void; isToday: boolean }) {
  const shown = lists.filter((l) => l.expectations || l.items.length);
  if (shown.length === 0) return null;
  return (
    <>
      {shown.map((l) => {
        const mine = items.filter((d) => d.coachId === l.coach_id);
        // Daily and some-days items are ticked for the day; weekly ones once in the week.
        const daily = mine.filter((d) => d.item.cadence !== 'weekly');
        const weekly = mine.filter((d) => d.item.cadence === 'weekly');
        const summary = checklistSummary(mine).replace(' today', isToday ? ' today' : ' this day');
        return (
          <Card key={l.coach_id} style={{ gap: Spacing.sm }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }} gap={Spacing.sm}>
              <Overline>{`From ${l.coach_name || 'your coach'}`}</Overline>
              {summary ? (
                <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                  {summary}
                </T>
              ) : null}
            </Row>
            {l.expectations ? <Expectations text={l.expectations} /> : null}
            {daily.length ? (
              <View>
                <T variant="footnote" style={{ fontWeight: '600' }}>
                  {isToday ? 'Today' : 'This day'}
                </T>
                {daily.map((d) => (
                  <TickRow key={d.ref} d={d} onToggle={() => onToggle(d)} />
                ))}
              </View>
            ) : null}
            {weekly.length ? (
              <View>
                <T variant="footnote" style={{ fontWeight: '600' }}>
                  This week
                </T>
                {weekly.map((d) => (
                  <TickRow key={d.ref} d={d} onToggle={() => onToggle(d)} />
                ))}
              </View>
            ) : null}
          </Card>
        );
      })}
    </>
  );
}

type Draft = { id: string; title: string; cadence: Cadence; days?: number };

/** "− 3 days a week +", from 2 to 6. */
function DaysStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const c = useTheme();
  const step = (dir: -1 | 1) => {
    const off = dir < 0 ? value <= 2 : value >= 6;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={dir < 0 ? 'Fewer days' : 'More days'}
        disabled={off}
        hitSlop={6}
        onPress={() => onChange(value + dir)}
        style={({ pressed }) => ({
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? c.pressed : c.surface,
          opacity: off ? 0.35 : 1,
        })}>
        <T style={{ fontSize: 20, lineHeight: 22, fontWeight: '600' }}>{dir < 0 ? '−' : '+'}</T>
      </Pressable>
    );
  };
  return (
    <Row gap={Spacing.md} style={{ alignSelf: 'flex-start' }}>
      {step(-1)}
      <T style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
        {value} days a week
      </T>
      {step(1)}
    </Row>
  );
}

/**
 * Coach's view of someone's day: your expectations and checklist for them, with what they've
 * ticked off that day and week, and a way to change it (they're notified when it changes).
 */
export function ChecklistEditor({ clientId, clientName, date }: { clientId: string; clientName: string; date: string }) {
  const c = useTheme();
  const { lists, items, reload } = useDayChecklist(clientId, date);
  // RLS shows a coach only their own checklist for this person.
  const mine = lists[0] ?? null;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const start = () => {
    setText(mine?.expectations ?? '');
    setRows(mine?.items.length ? mine.items.map((i) => ({ ...i })) : [{ id: newItemId(), title: '', cadence: 'daily' }]);
    setError(null);
    setSaved(false);
    setEditing(true);
  };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const items: ChecklistItem[] = rows.map((r) =>
        r.cadence === 'days' ? { id: r.id, title: r.title, cadence: 'days', days: r.days ?? 3 } : { id: r.id, title: r.title, cadence: r.cadence },
      );
      await saveChecklist(clientId, text, items);
      setEditing(false);
      setSaved(true);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const update = (id: string, patch: Partial<Draft>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  if (editing) {
    return (
      <Card style={{ gap: Spacing.md }}>
        <Overline>Expectations and checklist</Overline>
        <Field
          label="Your expectations (optional)"
          value={text}
          onChangeText={setText}
          multiline
          maxLength={2000}
          placeholder="e.g. Log everything by 9pm. Message me if a day goes off plan."
        />
        <View style={{ gap: Spacing.sm }}>
          <T variant="footnote">Checklist: they tick these off in aCcountable (and Ledger).</T>
          {rows.map((r) => (
            <View key={r.id} style={{ gap: 6, padding: Spacing.sm, borderRadius: Radius.md, backgroundColor: c.raised }}>
              <Row gap={Spacing.sm}>
                <TextInput
                  value={r.title}
                  onChangeText={(t) => update(r.id, { title: t })}
                  placeholder="e.g. 10k steps"
                  placeholderTextColor={c.text3}
                  maxLength={120}
                  accessibilityLabel="Checklist item"
                  style={{ flex: 1, color: c.text, fontSize: 16, minHeight: 40, paddingHorizontal: 4 }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${r.title || 'item'}`}
                  hitSlop={8}
                  onPress={() => setRows((all) => all.filter((x) => x.id !== r.id))}>
                  <Icon name="close" size={18} color={c.text3} />
                </Pressable>
              </Row>
              <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
                <Chip label="Daily" active={r.cadence === 'daily'} onPress={() => update(r.id, { cadence: 'daily' })} />
                <Chip label="Some days" active={r.cadence === 'days'} onPress={() => update(r.id, { cadence: 'days', days: r.days ?? 3 })} />
                <Chip label="Weekly" active={r.cadence === 'weekly'} onPress={() => update(r.id, { cadence: 'weekly' })} />
              </Row>
              {r.cadence === 'days' ? <DaysStepper value={r.days ?? 3} onChange={(n) => update(r.id, { days: n })} /> : null}
            </View>
          ))}
          {rows.length < 20 ? (
            <Button
              title="Add an item"
              icon="＋"
              variant="ghost"
              size="S"
              style={{ alignSelf: 'flex-start' }}
              onPress={() => setRows((all) => [...all, { id: newItemId(), title: '', cadence: 'daily' }])}
            />
          ) : null}
        </View>
        <ErrorText message={error} />
        <Row gap={Spacing.sm}>
          <Button title="Cancel" variant="secondary" onPress={() => setEditing(false)} style={{ flex: 1 }} />
          <Button title="Save and notify" onPress={save} loading={busy} style={{ flex: 1 }} />
        </Row>
      </Card>
    );
  }

  if (!mine || (!mine.expectations && mine.items.length === 0)) {
    return (
      <Card style={{ gap: Spacing.sm }}>
        <Overline>Expectations and checklist</Overline>
        <T variant="footnote">
          Set out what you expect of {clientName} and give them daily or weekly items to tick off. They see it on Today and
          are notified when you change it.
        </T>
        <Button title="Set expectations" variant="secondary" onPress={start} />
      </Card>
    );
  }

  const daily = items.filter((d) => d.item.cadence !== 'weekly');
  const weekly = items.filter((d) => d.item.cadence === 'weekly');
  return (
    <Card style={{ gap: Spacing.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Overline>Your checklist</Overline>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={start}>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
            Edit
          </T>
        </Pressable>
      </Row>
      {mine.expectations ? <Expectations text={mine.expectations} /> : null}
      {daily.length ? (
        <View>
          <T variant="footnote" style={{ fontWeight: '600' }}>
            {`This day · ${daily.filter((d) => d.done).length} of ${daily.length} ticked`}
          </T>
          {daily.map((d) => (
            <TickRow key={d.ref} d={d} />
          ))}
        </View>
      ) : null}
      {weekly.length ? (
        <View>
          <T variant="footnote" style={{ fontWeight: '600' }}>
            {`That week · ${weekly.filter((d) => d.done).length} of ${weekly.length} done`}
          </T>
          {weekly.map((d) => (
            <TickRow key={d.ref} d={d} />
          ))}
        </View>
      ) : null}
      {saved ? (
        <Row gap={6}>
          <Icon name="check" size={14} color={c.good} strokeWidth={2.6} />
          <T variant="footnote">Saved. {clientName} has been notified.</T>
        </Row>
      ) : null}
    </Card>
  );
}
