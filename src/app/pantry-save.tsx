import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { CountStepper, FOOTER_SPACE, GramsField, Overline, SheetFooter } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, fmt, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useMealSlots } from '@/hooks/use-profile';
import { useTheme } from '@/hooks/use-theme';
import { getFoods, type FoodEntry, type Meal } from '@/lib/api';
import { pantryClusters, pantryFromEntry, pantryFromGroup, savePantryDrafts, type NewPantryItem } from '@/lib/pantry';
import { notifyPantrySaved } from '@/lib/pantry-notice';

interface Draft {
  name: string;
  grams: string;
  meals: Meal[];
  include: boolean;
}

const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')));
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Diary foods on their way to the pantry: change the name, the usual portion and the meals it's
 * for, or leave one out, before anything is saved. A group from the diary is saved as one pantry
 * food (1 serving of everything in it); with ?group=<name> all the foods are that group.
 */
export default function PantrySaveScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ ids?: string; group?: string }>();
  const group = params.group?.trim() || null;
  const ids = (params.ids ?? '').split(',').filter(Boolean);
  const slots = useMealSlots();
  const { data: entries, error: loadError } = useAsync(() => getFoods(ids), `pantry-save:${params.ids}`);
  const [edits, setEdits] = useState<Record<string, Partial<Draft>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!entries) {
    return <Screen padTop={false}>{loadError ? <ErrorText message={loadError} /> : <Loading />}</Screen>;
  }

  // A group is one row: a stand-in entry named after it, with everything in it added up.
  const sources: { entry: FoodEntry; base: NewPantryItem | null; parts?: string[] }[] = pantryClusters(entries, group).map((cl) =>
    cl.group
      ? {
          entry: { ...cl.entries[0], id: cl.key, name: cl.name, grams: null },
          base: pantryFromGroup(cl.name, cl.entries),
          parts: cl.entries.map((x) => x.name),
        }
      : { entry: cl.entries[0], base: pantryFromEntry(cl.entries[0]) },
  );
  const rows = sources.map(({ entry: e, base, parts }) => {
    const draft: Draft = {
      name: base?.name ?? e.name,
      grams: base ? String(base.portion_g) : '',
      meals: base?.meals ?? [e.meal],
      include: !!base,
      ...edits[e.id],
    };
    return { entry: e, base, draft, parts };
  });
  const set = (id: string, patch: Partial<Draft>) => setEdits((all) => ({ ...all, [id]: { ...all[id], ...patch } }));

  const chosen = rows.filter((r) => r.base && r.draft.include);
  const invalid = chosen.some((r) => !r.draft.name.trim())
    ? 'Give each food a name'
    : chosen.some((r) => !(num(r.draft.grams) > 0 && num(r.draft.grams) <= 5000))
      ? 'Enter each portion in grams (up to 5000)'
      : null;

  async function save() {
    if (invalid || chosen.length === 0) return;
    setBusy(true);
    setError(null);
    const items: NewPantryItem[] = chosen.map(({ base, draft }) => ({
      ...base!,
      name: draft.name.trim().slice(0, 200),
      portion_g: round1(num(draft.grams)),
      ...(base!.unit_name ? { unit_g: base!.unit_g } : {}),
      meals: draft.meals,
    }));
    try {
      const r = await savePantryDrafts(items);
      router.back();
      notifyPantrySaved({ ...r, skipped: rows.filter((x) => !x.base).length }, items.length === 1 ? items[0].name : undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: 'Save to pantry' }} />
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.xl}>
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          Set the portion you usually have. Calories and macros follow the amount you change it to.
          {rows.some((r) => r.parts) ? ' A group is saved as one food: 1 serving of everything in it.' : ''}
        </T>
        {rows.map((r) => (
          <FoodDraft key={r.entry.id} entry={r.entry} base={r.base} draft={r.draft} parts={r.parts} slots={slots} onChange={(p) => set(r.entry.id, p)} />
        ))}
        <ErrorText message={invalid ?? error} />
      </Screen>
      <SheetFooter>
        <Button
          title={chosen.length ? `Save ${chosen.length === 1 ? 'to pantry' : `${chosen.length} foods to pantry`}` : 'Nothing to save'}
          size="L"
          onPress={save}
          loading={busy}
          disabled={!!invalid || chosen.length === 0}
        />
      </SheetFooter>
    </View>
  );
}

function FoodDraft({
  entry,
  base,
  draft,
  parts,
  slots,
  onChange,
}: {
  entry: FoodEntry;
  base: NewPantryItem | null;
  draft: Draft;
  /** For a group: the foods in it. */
  parts?: string[];
  slots: ReturnType<typeof useMealSlots>;
  onChange: (patch: Partial<Draft>) => void;
}) {
  const c = useTheme();
  if (!base) {
    return (
      <Card style={{ gap: 4 }}>
        <T style={{ fontWeight: '600' }}>{entry.name}</T>
        <T variant="footnote">No calories logged, so there’s nothing to save to the pantry.</T>
      </Card>
    );
  }
  const g = num(draft.grams);
  const per = (v100: number) => (Number.isFinite(g) ? (v100 * g) / 100 : 0);
  const unit = base.unit_name && base.unit_g ? { name: base.unit_name, grams: base.unit_g } : null;
  const off = !draft.include;

  return (
    <Card style={{ gap: Spacing.md, opacity: off ? 0.55 : 1 }}>
      <Row gap={Spacing.sm}>
        <TextInput
          value={draft.name}
          onChangeText={(name) => onChange({ name })}
          accessibilityLabel="Name in your pantry"
          editable={!off}
          selectionColor={c.accentLine}
          maxLength={200}
          style={{
            flex: 1,
            minWidth: 0,
            height: 44,
            borderRadius: 12,
            backgroundColor: off ? 'transparent' : c.raised,
            paddingHorizontal: 12,
            fontSize: 17,
            fontWeight: '600',
            color: c.text,
          }}
        />
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => onChange({ include: off })}>
          <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
            {off ? 'Include' : 'Leave out'}
          </T>
        </Pressable>
      </Row>
      {off ? null : (
        <>
          {parts ? (
            <T variant="footnote" numberOfLines={3}>
              Group of {parts.length}: {parts.join(', ')}
            </T>
          ) : null}
          <Overline>Usual portion</Overline>
          {unit ? (
            <CountStepper unit={unit} grams={Number.isFinite(g) ? g : unit.grams} onChange={(v) => onChange({ grams: String(round1(v)) })} showWeight={false} />
          ) : (
            <GramsField value={draft.grams} onChangeText={(grams) => onChange({ grams })} height={56} />
          )}
          <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
            ≈ {fmt(per(base.kcal_100g))} kcal · P {fmt(per(base.protein_100g))} · C {fmt(per(base.carbs_100g))} · F {fmt(per(base.fat_100g))}
            {entry.grams ? ` · you logged ${fmt(entry.grams)} g` : ''}
          </T>
          <Overline>Usually eaten at</Overline>
          <Row style={{ flexWrap: 'wrap' }}>
            {slots.map((s) => (
              <Chip
                key={s.key}
                label={s.label}
                active={draft.meals.includes(s.key)}
                onPress={() =>
                  onChange({ meals: draft.meals.includes(s.key) ? draft.meals.filter((m) => m !== s.key) : [...draft.meals, s.key] })
                }
              />
            ))}
          </Row>
        </>
      )}
    </Card>
  );
}
