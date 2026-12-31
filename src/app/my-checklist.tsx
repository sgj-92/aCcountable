import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DatesEditor, ItemsEditor, type Draft } from '@/components/coach-checklist';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Chip, ErrorText, Field, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import type { ChecklistItem, CoachChecklist } from '@/lib/checklist-logic';
import { newItemId } from '@/lib/checklist-logic';
import { checklistsFor, deleteOwnChecklist, myCoaches, saveOwnChecklist, type ChecklistDates, type Person } from '@/lib/coach';
import { today } from '@/lib/dates';

/**
 * Tasks a coach gave you in person, added to track here: for a coach you're linked with (they see
 * it too) or someone not on aCcountable. `coach`: the list to edit.
 */
export default function MyChecklistScreen() {
  const params = useLocalSearchParams<{ coach?: string }>();
  const me = useAuth().session?.user.id ?? '';
  const { data, error } = useAsync(async () => {
    const [coaches, lists] = await Promise.all([myCoaches(true), checklistsFor(me)]);
    return { coaches: coaches.filter((p) => p.kind !== 'support'), own: lists.filter((l) => l.added_by === 'client') };
  }, `my-checklist:${me}`);
  if (!data || !me) return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  return <Form me={me} coaches={data.coaches} own={data.own} initial={params.coach} />;
}

const nameOf = (p: Person) => p.name || p.email || 'Your coach';

function Form({ me, coaches, own, initial }: { me: string; coaches: Person[]; own: CoachChecklist[]; initial?: string }) {
  const c = useTheme();
  // Who gave them: a linked coach's id, or your own id for someone not on aCcountable.
  const [who, setWho] = useState(initial ?? coaches[0]?.id ?? me);
  const listFor = (id: string) => own.find((l) => l.coach_id === id) ?? null;
  const [existing, setExisting] = useState(() => listFor(who));
  const [name, setName] = useState(existing?.coach_name ?? '');
  const [text, setText] = useState(existing?.expectations ?? '');
  const [rows, setRows] = useState<Draft[]>(() => draftsOf(existing));
  const [dates, setDates] = useState<ChecklistDates>(() => datesOf(existing));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pick(id: string) {
    const l = listFor(id);
    setWho(id);
    setExisting(l);
    setName(l?.coach_name ?? '');
    setText(l?.expectations ?? '');
    setRows(draftsOf(l));
    setDates(datesOf(l));
  }

  const someoneElse = who === me;
  const coach = coaches.find((p) => p.id === who);
  const hasItems = rows.some((r) => r.title.trim());
  const canSave = (hasItems || !!text.trim()) && (!someoneElse || !!name.trim());

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const items: ChecklistItem[] = rows.map((r) =>
        r.cadence === 'days' ? { id: r.id, title: r.title, cadence: 'days', days: r.days ?? 3 } : { id: r.id, title: r.title, cadence: r.cadence },
      );
      await saveOwnChecklist(me, who, someoneElse ? name : coach ? nameOf(coach) : name, text, items, dates);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteOwnChecklist(me, who);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.lg}>
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          Add tasks a coach gave you in person, to tick off on Today and see on your Journey.
        </T>
        <Overline>Who gave them?</Overline>
        <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
          {coaches.map((p) => (
            <Chip key={p.id} label={nameOf(p)} active={who === p.id} onPress={() => pick(p.id)} disabled={!!initial && initial !== p.id} />
          ))}
          <Chip label="Someone not on aCcountable" active={someoneElse} onPress={() => pick(me)} disabled={!!initial && initial !== me} />
        </Row>
        {someoneElse ? (
          <Field label="Their name" value={name} onChangeText={setName} placeholder="e.g. Dan at the gym" maxLength={80} />
        ) : (
          <T variant="footnote" style={{ paddingHorizontal: 4 }}>
            {coach ? `${nameOf(coach)} sees these and what you tick, alongside their own checklist for you.` : ''}
          </T>
        )}
        <Field
          label="What they expect (optional)"
          value={text}
          onChangeText={setText}
          multiline
          maxLength={2000}
          placeholder="e.g. Protein with every meal. Stretch after every session."
        />
        <Overline>Tasks</Overline>
        <View style={{ gap: Spacing.sm }}>
          <ItemsEditor rows={rows} setRows={setRows} />
        </View>
        <DatesEditor dates={dates} setDates={setDates} />
        <ErrorText message={error} />
        {existing ? <Button title="Remove these tasks" variant="ghost" onPress={remove} disabled={busy} style={{ alignSelf: 'center' }} /> : null}
      </Screen>
      <SheetFooter>
        <Button title="Save" size="L" onPress={save} loading={busy} disabled={!canSave} />
      </SheetFooter>
    </View>
  );
}

// A new list starts today with no end date; one saved before there were dates keeps "since it began".
function datesOf(l: CoachChecklist | null): ChecklistDates {
  return l ? { startsOn: l.starts_on ?? null, endsOn: l.ends_on ?? null } : { startsOn: today(), endsOn: null };
}

function draftsOf(l: CoachChecklist | null): Draft[] {
  return l?.items.length ? l.items.map((i) => ({ ...i })) : [{ id: newItemId(), title: '', cadence: 'daily' }];
}
