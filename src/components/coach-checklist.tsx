import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Field, Row, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { DayField } from '@/components/day-field';
import {
  activeOn,
  checklistSummary,
  datesLabel,
  dayChecklist,
  listKey,
  metAim,
  newItemId,
  weekDates,
  type Cadence,
  type ChecklistItem,
  type ChecklistTick,
  type CoachChecklist,
  type DayItem,
} from '@/lib/checklist-logic';
import { checklistsFor, saveChecklist, setTick, ticksFor, type ChecklistDates } from '@/lib/coach';
import { addDays, formatDay, today } from '@/lib/dates';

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
  // `active`: the lists that apply on the day (within their From and To dates).
  return { lists, active: lists.filter((l) => activeOn(l, date)), items: dayChecklist(lists, ticks, date), toggle, reload: load };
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
export function ChecklistCard({
  lists,
  items,
  onToggle,
  isToday,
  canAdd = false,
}: {
  lists: CoachChecklist[];
  items: DayItem[];
  onToggle: (d: DayItem) => void;
  isToday: boolean;
  /** Offer to add tasks a coach gave you in person (on your own diary). */
  canAdd?: boolean;
}) {
  const c = useTheme();
  const shown = lists.filter((l) => l.expectations || l.items.length);
  // No checklists yet: still offer to add one given in person (or nothing, on someone else's day).
  if (shown.length === 0) {
    if (!canAdd || !isToday) return null;
    return (
      <Card style={{ gap: Spacing.sm }}>
        <Overline>Checklist</Overline>
        <T variant="footnote">Got tasks from a coach in person? Add them to tick off each day, on the widget too.</T>
        <Button
          title="Add tasks a coach gave you"
          icon="📋"
          variant="secondary"
          size="S"
          style={{ alignSelf: 'flex-start' }}
          onPress={() => router.push('/my-checklist')}
        />
      </Card>
    );
  }
  return (
    <>
      {shown.map((l) => {
        const own = l.added_by === 'client';
        const mine = items.filter((d) => d.list === listKey(l));
        // Daily and some-days items are ticked for the day; weekly ones once in the week.
        const daily = mine.filter((d) => d.item.cadence !== 'weekly');
        const weekly = mine.filter((d) => d.item.cadence === 'weekly');
        const summary = checklistSummary(mine).replace(' today', isToday ? ' today' : ' this day');
        return (
          <Card key={listKey(l)} style={{ gap: Spacing.sm }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }} gap={Spacing.sm}>
              <Overline badge={own ? 'In person' : undefined}>{`From ${l.coach_name || 'your coach'}`}</Overline>
              {summary && !own ? (
                <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                  {summary}
                </T>
              ) : null}
            </Row>
            {summary && own ? (
              <T variant="footnote" style={{ fontVariant: ['tabular-nums'], marginTop: -4 }}>
                {summary}
              </T>
            ) : null}
            {own && canAdd ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Edit the tasks from ${l.coach_name || 'your coach'}`}
                hitSlop={8}
                style={{ alignSelf: 'flex-start' }}
                onPress={() => router.push({ pathname: '/my-checklist', params: { coach: l.coach_id } })}>
                <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
                  You added these · Edit
                </T>
              </Pressable>
            ) : null}
            {l.ends_on ? (
              <T variant="footnote" style={{ marginTop: -4 }}>
                {datesLabel(l, formatDay)}
              </T>
            ) : null}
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
      {canAdd ? <AddOwnChecklist /> : null}
    </>
  );
}

/** "+ Add tasks a coach gave you": for checklists given in person. */
export function AddOwnChecklist() {
  return (
    <Button
      title="Add tasks a coach gave you"
      icon="＋"
      variant="ghost"
      size="S"
      style={{ alignSelf: 'flex-start' }}
      onPress={() => router.push('/my-checklist')}
    />
  );
}

/**
 * When a checklist applies: From a day (or "Since it began" for one set up before there were
 * dates) To a day, or with no end date.
 */
export function DatesEditor({ dates, setDates, who }: { dates: ChecklistDates; setDates: (d: ChecklistDates) => void; who?: string }) {
  const { startsOn, endsOn } = dates;
  const t = today();
  const from = startsOn ?? t;
  const weeks = (n: number) => addDays(from, n * 7 - 1);
  const setFrom = (d: string | null) => setDates({ startsOn: d, endsOn: endsOn && d && endsOn < d ? d : endsOn });
  return (
    <View style={{ gap: Spacing.md }}>
      <Overline>When</Overline>
      {startsOn === null ? (
        <View style={{ gap: 6 }}>
          <T variant="footnote">From</T>
          <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
            <Chip label="Since it began" active onPress={() => {}} />
            <Chip label="Pick a start date" active={false} onPress={() => setFrom(t)} />
          </Row>
        </View>
      ) : (
        <View style={{ gap: Spacing.sm }}>
          <DayField label="From" value={startsOn} onChange={setFrom} chips={false} />
          <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
            <Chip label="Today" active={startsOn === t} onPress={() => setFrom(t)} />
            <Chip label="Tomorrow" active={startsOn === addDays(t, 1)} onPress={() => setFrom(addDays(t, 1))} />
            <Chip label="Next Monday" active={startsOn === nextMonday(t)} onPress={() => setFrom(nextMonday(t))} />
          </Row>
        </View>
      )}
      <View style={{ gap: 6 }}>
        <T variant="footnote">To</T>
        <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
          <Chip label="No end date" active={endsOn === null} onPress={() => setDates({ startsOn, endsOn: null })} />
          {[1, 4, 12].map((n) => (
            <Chip key={n} label={n === 1 ? '1 week' : `${n} weeks`} active={endsOn === weeks(n)} onPress={() => setDates({ startsOn, endsOn: weeks(n) })} />
          ))}
          <Chip
            label="Pick an end date"
            active={endsOn !== null && ![1, 4, 12].some((n) => endsOn === weeks(n))}
            onPress={() => setDates({ startsOn, endsOn: endsOn ?? weeks(4) })}
          />
        </Row>
      </View>
      {endsOn !== null ? <DayField label="Last day" value={endsOn} onChange={(d) => setDates({ startsOn, endsOn: d })} chips={false} min={startsOn ?? undefined} /> : null}
      <T variant="footnote" style={{ paddingHorizontal: 4 }}>
        {`${who ? `${who} sees these` : 'These show on Today'} ${startsOn ? `from ${formatDay(startsOn)}` : 'from when it began'}${endsOn ? ` to ${formatDay(endsOn)} (the last day)` : ', with no end date'}.`}
      </T>
    </View>
  );
}

/** The Monday after a day (a week on, if it's a Monday). */
function nextMonday(date: string): string {
  const day = new Date(`${date}T12:00:00`).getDay();
  return addDays(date, ((8 - day) % 7) || 7);
}

export type Draft = { id: string; title: string; cadence: Cadence; days?: number };

/** Editing a checklist's items: title, and daily, some days a week, or weekly. */
export function ItemsEditor({ rows, setRows }: { rows: Draft[]; setRows: (f: (all: Draft[]) => Draft[]) => void }) {
  const c = useTheme();
  const update = (id: string, patch: Partial<Draft>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <>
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
    </>
  );
}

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
  const { lists, items: all, reload } = useDayChecklist(clientId, date);
  // RLS shows a coach only their own lists for this person: theirs, and any the person added
  // for them (tasks given in person).
  const mine = lists.find((l) => l.added_by !== 'client') ?? null;
  const added = lists.find((l) => l.added_by === 'client' && (l.expectations || l.items.length)) ?? null;
  const items = all.filter((d) => mine && d.list === listKey(mine));
  const addedItems = all.filter((d) => added && d.list === listKey(added));
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Draft[]>([]);
  const [dates, setDates] = useState<ChecklistDates>({ startsOn: null, endsOn: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const start = () => {
    setText(mine?.expectations ?? '');
    setDates(mine ? { startsOn: mine.starts_on ?? null, endsOn: mine.ends_on ?? null } : { startsOn: today(), endsOn: null });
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
      await saveChecklist(clientId, text, items, dates);
      setEditing(false);
      setSaved(true);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }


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
          <ItemsEditor rows={rows} setRows={setRows} />
        </View>
        <DatesEditor dates={dates} setDates={setDates} who={clientName} />
        <ErrorText message={error} />
        <Row gap={Spacing.sm}>
          <Button title="Cancel" variant="secondary" onPress={() => setEditing(false)} style={{ flex: 1 }} />
          <Button title="Save and notify" onPress={save} loading={busy} style={{ flex: 1 }} />
        </Row>
      </Card>
    );
  }

  // Tasks you gave them in person, which they added themselves (read-only here).
  const addedCard = added ? (
    <Card style={{ gap: Spacing.sm }}>
      <Overline badge="In person">{`Added by ${clientName}`}</Overline>
      <T variant="footnote">Tasks you gave {clientName} in person, which they added to track here. Only they can change these.</T>
      {added.expectations ? <Expectations text={added.expectations} /> : null}
      {addedItems.map((d) => (
        <TickRow key={d.ref} d={d} />
      ))}
    </Card>
  ) : null;

  if (!mine || (!mine.expectations && mine.items.length === 0)) {
    return (
      <>
        <Card style={{ gap: Spacing.sm }}>
        <Overline>Expectations and checklist</Overline>
        <T variant="footnote">
          Set out what you expect of {clientName} and give them daily or weekly items to tick off. They see it on Today and
          are notified when you change it.
        </T>
        <Button title="Set expectations" variant="secondary" onPress={start} />
        </Card>
        {addedCard}
      </>
    );
  }

  const daily = items.filter((d) => d.item.cadence !== 'weekly');
  const weekly = items.filter((d) => d.item.cadence === 'weekly');
  return (
    <>
    <Card style={{ gap: Spacing.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Overline>Your checklist</Overline>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={start}>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
            Edit
          </T>
        </Pressable>
      </Row>
      {datesLabel(mine, formatDay) ? (
        <T variant="footnote" style={{ marginTop: -4 }}>
          {datesLabel(mine, formatDay)}
          {activeOn(mine, date) ? '' : ' · not on this day'}
        </T>
      ) : null}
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
    {addedCard}
    </>
  );
}
