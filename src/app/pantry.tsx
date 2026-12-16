import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Skeleton } from '@/components/skeleton';
import { Button, Card, ErrorText, fmt, IconButton, Num, Row, Screen, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useMealSlots, useProfile } from '@/hooks/use-profile';
import { useTheme } from '@/hooks/use-theme';
import type { Meal } from '@/lib/api';
import { isValidISODate, today } from '@/lib/dates';
import { countLabel, estimateMeals, type FoodResult } from '@/lib/foods';
import { SLOT_KEYS } from '@/lib/meals';
import {
  addPantryToPlan,
  categoryOf,
  cleanCategory,
  groupPantry,
  listPantry,
  matchesSearch,
  MAX_CATEGORIES,
  pantryCategories,
  pantryFromFood,
  portionKcal,
  portionLabel,
  savePantryCategories,
  savePantryItems,
  setPantryCategory,
  type PantryItem,
} from '@/lib/pantry';
import { listPlanItems } from '@/lib/plans';

interface Draft {
  key: string;
  meal: Meal;
  food: FoodResult;
  grams: number;
  include: boolean;
}

const isMeal = (m: string): m is Meal => (SLOT_KEYS as readonly string[]).includes(m);

/**
 * Your pantry: the foods in your diet with their usual portions, grouped by category
 * (Foods, Drinks, Snacks and any you add) and searchable.
 * With ?pick=plan it becomes a picker that adds the chosen foods to that day's plan.
 */
export default function PantryScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ pick?: string; date?: string }>();
  const picking = params.pick === 'plan';
  const date = params.date && isValidISODate(params.date) ? params.date : today();
  const slots = useMealSlots();
  const { profile, reload: reloadProfile } = useProfile();
  const { data, error, reload } = useAsync(listPantry, 'pantry');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** Adding a category (from null) or renaming one. */
  const [catEdit, setCatEdit] = useState<{ from: string | null; text: string } | null>(null);

  const missing = error != null && /isn’t set up/.test(error);
  const items = data ?? [];
  const searching = query.trim().length > 0;
  const categories = pantryCategories(profile?.pantry_categories, items);
  const shown = searching ? items.filter((p) => matchesSearch(p.name, query)) : items;
  // Empty categories show while browsing, so a new one has somewhere to appear.
  const groups = groupPantry(shown, categories).filter((g) => g.rows.length > 0 || (!searching && !picking && items.length > 0));
  const draftGroups = categories
    .map((name) => ({ name, rows: (drafts ?? []).filter((d) => categoryOf({ name: d.food.name, category: null }, categories) === name) }))
    .filter((g) => g.rows.length > 0);

  async function saveCategory() {
    if (!catEdit || !profile) return;
    const name = cleanCategory(catEdit.text);
    if (!name) return;
    const clash = categories.find((c) => c.toLowerCase() === name.toLowerCase() && c !== catEdit.from);
    if (clash) {
      setActionError(`You already have “${clash}”.`);
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      if (catEdit.from == null) {
        await savePantryCategories(profile.id, [...categories, name]);
      } else {
        const from = catEdit.from;
        // Foods only guessed into it move with it, so renaming "Drinks" keeps the drinks together.
        const ids = items.filter((p) => categoryOf(p, categories) === from).map((p) => p.id);
        await savePantryCategories(profile.id, categories.map((c) => (c === from ? name : c)));
        await setPantryCategory(ids, name);
      }
      setCatEdit(null);
      await reloadProfile();
      reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function removeCategory(name: string) {
    if (!profile || categories.length <= 1) return;
    const ids = items.filter((p) => categoryOf(p, categories) === name).map((p) => p.id);
    const go = async () => {
      setBusy(true);
      setActionError(null);
      try {
        await savePantryCategories(profile.id, categories.filter((c) => c !== name));
        await setPantryCategory(ids, null);
        await reloadProfile();
        reload();
      } catch (e) {
        setActionError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };
    if (ids.length === 0) {
      go();
      return;
    }
    Alert.alert(
      `Remove “${name}”?`,
      ids.length === 1
        ? 'The food in it stays in your pantry and moves to another category.'
        : `The ${ids.length} foods in it stay in your pantry and move to another category.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: go },
      ],
    );
  }

  const categoryMenu = (name: string) =>
    showMenu(
      [
        { label: 'Rename', onPress: () => setCatEdit({ from: name, text: name }) },
        ...(categories.length > 1 ? [{ label: 'Remove category', destructive: true, onPress: () => removeCategory(name) }] : []),
      ],
      name,
    );

  async function estimate() {
    if (text.trim().length < 2) return;
    setBusy(true);
    setActionError(null);
    try {
      const r = await estimateMeals(
        text.trim(),
        slots.map((s) => ({ key: s.key, label: s.label })),
      );
      if (r.length === 0) {
        setActionError('The AI couldn’t find any foods in that. Try one food per line.');
        return;
      }
      setDrafts(
        r.map((x, i) => ({
          key: `${i}:${x.food.name}`,
          meal: isMeal(x.meal) ? x.meal : slots[0].key,
          food: x.food,
          grams: x.food.servings[0]?.grams ?? 100,
          include: true,
        })),
      );
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveDrafts() {
    const chosen = (drafts ?? []).filter((d) => d.include);
    if (chosen.length === 0) return;
    setBusy(true);
    setActionError(null);
    try {
      await savePantryItems(chosen.map((d) => pantryFromFood(d.food, d.grams, d.meal)));
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setDrafts(null);
      setText('');
      setAdding(false);
      reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function addToPlan() {
    const chosen = items.filter((p) => picked.has(p.id));
    if (chosen.length === 0) return;
    setBusy(true);
    setActionError(null);
    try {
      const existing = await listPlanItems(date);
      await addPantryToPlan(chosen, date, existing.length, slots[0].key);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.back();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const footer = drafts ? (
    <Button
      title={`Save ${drafts.filter((d) => d.include).length} to pantry`}
      size="L"
      onPress={saveDrafts}
      loading={busy}
      disabled={!drafts.some((d) => d.include)}
    />
  ) : picking ? (
    <Button
      title={picked.size ? `Add ${picked.size} to the plan` : 'Choose foods to plan'}
      size="L"
      onPress={addToPlan}
      loading={busy}
      disabled={picked.size === 0}
    />
  ) : adding ? (
    <Button title={busy ? 'Working it out…' : 'Estimate these foods'} icon="✨" size="L" onPress={estimate} loading={busy} disabled={text.trim().length < 2} />
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: picking ? 'Plan from pantry' : 'Pantry' }} />
      <Screen padTop={false} padBottom={footer ? FOOTER_SPACE + Spacing.xl : undefined}>
        {missing ? (
          <Card hero>
            <T variant="headline">One setup step left</T>
            <T variant="footnote">
              The pantry needs a new table in your database. Run the pantry SQL in Supabase’s SQL Editor, then reopen this screen.
            </T>
          </Card>
        ) : drafts ? (
          <>
            <T variant="footnote" style={{ paddingHorizontal: 4 }}>
              Check the usual portions (− / +) and leave out anything wrong (✕). Each food is filed by what it is; you can
              move it to another category afterwards.
            </T>
            {draftGroups.map((g) => (
              <View key={g.name} style={{ gap: Spacing.sm }}>
                <Overline>{g.name}</Overline>
                <Card style={{ gap: 0, paddingVertical: 4, paddingRight: Spacing.sm }}>
                  {g.rows.map((d, n) => (
                    <DraftRow
                      key={d.key}
                      draft={d}
                      first={n === 0}
                      onChange={(patch) => setDrafts((all) => (all ?? []).map((x) => (x.key === d.key ? { ...x, ...patch } : x)))}
                    />
                  ))}
                </Card>
              </View>
            ))}
            <ErrorText message={actionError} />
            <Button title="Start over" variant="ghost" onPress={() => setDrafts(null)} style={{ alignSelf: 'center' }} />
          </>
        ) : (
          <>
            {!picking ? (
              adding ? (
                <View style={{ gap: Spacing.sm }}>
                  <T variant="footnote" style={{ paddingHorizontal: 4 }}>
                    List the foods in your diet, by meal if you like, with how much you usually have. The AI fills in the
                    nutrition; you check it before saving.
                  </T>
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    placeholder={`${slots[0]?.label ?? 'Breakfast'}: 2 eggs, 40 g oats, 30 g whey\n${slots[1]?.label ?? 'Lunch'}: 150 g chicken breast, 125 g rice\nSnacks: 1 gluten free muffin, 170 g Greek yoghurt`}
                    placeholderTextColor={c.text3}
                    selectionColor={c.accentLine}
                    multiline
                    autoFocus
                    maxLength={2000}
                    accessibilityLabel="Foods to add to your pantry"
                    style={{
                      minHeight: 180,
                      backgroundColor: c.raised,
                      color: c.text,
                      borderRadius: 16,
                      paddingHorizontal: 14,
                      paddingTop: 12,
                      paddingBottom: 12,
                      fontSize: 17,
                      lineHeight: 24,
                      textAlignVertical: 'top',
                    }}
                  />
                  <ErrorText message={actionError} />
                  <Button title="Cancel" variant="ghost" onPress={() => setAdding(false)} style={{ alignSelf: 'center' }} />
                </View>
              ) : (
                <Row gap={Spacing.sm}>
                  <Button title="Add foods" icon="✨" onPress={() => setAdding(true)} style={{ flex: 1 }} />
                  <Button
                    title="From the database"
                    variant="secondary"
                    onPress={() => router.push({ pathname: '/food', params: { pantry: '1' } })}
                    style={{ flex: 1 }}
                  />
                </Row>
              )
            ) : (
              <T variant="footnote" style={{ paddingHorizontal: 4 }}>
                Tick the foods you’re planning to eat. They go under the meal you usually have them at, and the plan works out
                amounts around your usual portions.
              </T>
            )}

            {items.length > 0 ? (
              <Row gap={Spacing.sm} style={{ height: 44, backgroundColor: c.raised, borderRadius: Radius.md, paddingHorizontal: 12 }}>
                <Icon name="search" size={16} color={c.text3} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search your pantry"
                  placeholderTextColor={c.text3}
                  selectionColor={c.accentLine}
                  autoCorrect={false}
                  accessibilityLabel="Search your pantry"
                  returnKeyType="search"
                  style={{ flex: 1, height: '100%', color: c.text, fontSize: 16 }}
                />
                {searching ? (
                  <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery('')}>
                    <Icon name="close" size={16} color={c.text3} strokeWidth={2.4} />
                  </Pressable>
                ) : null}
              </Row>
            ) : null}
            {searching && data && shown.length === 0 ? (
              <T variant="footnote" style={{ paddingHorizontal: 4 }}>
                Nothing in your pantry matches “{query.trim()}”.
              </T>
            ) : null}

            {!data && !error ? (
              <Card style={{ gap: Spacing.md }}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} height={16} radius={8} width={`${70 - i * 15}%`} />
                ))}
              </Card>
            ) : null}
            {error && !missing ? <ErrorText message={error} /> : null}

            {data && items.length === 0 && !adding ? (
              <Card hero style={{ gap: Spacing.sm }}>
                <T variant="headline">Your pantry is empty</T>
                <T variant="footnote">
                  Add the foods you eat as part of your diet with your usual portions. Then log them with one tap in Add food,
                  and build plans from them without retyping.
                </T>
              </Card>
            ) : null}

            {groups.map((g) => (
              <View key={g.name} style={{ gap: Spacing.sm }}>
                <Row style={{ justifyContent: 'space-between', minHeight: 24 }}>
                  <Overline>{`${g.name} · ${g.rows.length}`}</Overline>
                  {!picking && !searching ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Options for ${g.name}`}
                      hitSlop={10}
                      onPress={() => categoryMenu(g.name)}
                      style={{ paddingHorizontal: 6 }}>
                      <Icon name="more" size={18} color={c.text3} />
                    </Pressable>
                  ) : null}
                </Row>
                {catEdit?.from === g.name ? (
                  <CategoryField
                    value={catEdit.text}
                    onChange={(text) => setCatEdit({ ...catEdit, text })}
                    onSave={saveCategory}
                    onCancel={() => setCatEdit(null)}
                    busy={busy}
                    label={`Rename ${g.name}`}
                  />
                ) : null}
                {g.rows.length === 0 ? (
                  <T variant="footnote" style={{ paddingHorizontal: 4 }}>
                    Nothing here yet. Open a food and pick “{g.name}” to move it here.
                  </T>
                ) : (
                <Card style={{ gap: 0, paddingVertical: 4, paddingRight: Spacing.sm }}>
                  {g.rows.map((p, n) => (
                    <PantryRow
                      key={p.id}
                      item={p}
                      first={n === 0}
                      selected={picking ? picked.has(p.id) : undefined}
                      onPress={() =>
                        picking ? toggle(p.id) : router.push({ pathname: '/pantry-item', params: { id: p.id } })
                      }
                    />
                  ))}
                </Card>
                )}
              </View>
            ))}
            {!picking && !searching && data && items.length > 0 && !adding ? (
              catEdit?.from === null ? (
                <CategoryField
                  value={catEdit.text}
                  onChange={(text) => setCatEdit({ ...catEdit, text })}
                  onSave={saveCategory}
                  onCancel={() => setCatEdit(null)}
                  busy={busy}
                  label="New category"
                />
              ) : categories.length < MAX_CATEGORIES ? (
                <Button
                  title="Add category"
                  variant="ghost"
                  icon="+"
                  disabled={!profile}
                  onPress={() => setCatEdit({ from: null, text: '' })}
                  style={{ alignSelf: 'center' }}
                />
              ) : null
            ) : null}
            {picking || (!adding && !drafts) ? <ErrorText message={actionError} /> : null}
          </>
        )}
      </Screen>
      {footer ? <SheetFooter>{footer}</SheetFooter> : null}
    </View>
  );
}

function CategoryField({
  value,
  onChange,
  onSave,
  onCancel,
  busy,
  label,
}: {
  value: string;
  onChange: (s: string) => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
  label: string;
}) {
  const c = useTheme();
  return (
    <Row gap={Spacing.sm}>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="e.g. Supplements"
        placeholderTextColor={c.text3}
        selectionColor={c.accentLine}
        autoFocus
        maxLength={40}
        returnKeyType="done"
        onSubmitEditing={onSave}
        accessibilityLabel={label}
        style={{ flex: 1, height: 44, backgroundColor: c.raised, color: c.text, borderRadius: Radius.md, paddingHorizontal: 12, fontSize: 16 }}
      />
      <Button title="Save" size="S" onPress={onSave} loading={busy} disabled={!value.trim()} />
      <Button title="Cancel" size="S" variant="ghost" onPress={onCancel} />
    </Row>
  );
}

function PantryRow({
  item,
  first,
  selected,
  onPress,
}: {
  item: PantryItem;
  first: boolean;
  /** Defined in pick mode. */
  selected?: boolean;
  onPress: () => void;
}) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'checkbox'}
      accessibilityState={selected === undefined ? undefined : { checked: selected }}
      accessibilityLabel={`${item.name}, usually ${portionLabel(item, item.portion_g)}, ${portionKcal(item, item.portion_g)} kcal`}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: c.line,
        opacity: pressed ? 0.6 : 1,
      })}>
      {selected !== undefined ? (
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            borderWidth: selected ? 0 : 2,
            borderColor: c.text3,
            backgroundColor: selected ? c.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          {selected ? <Icon name="check" size={14} color={c.onAccent} strokeWidth={3} /> : null}
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <T numberOfLines={2}>{item.name}</T>
        <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
          Usually {portionLabel(item, item.portion_g)}
        </T>
      </View>
      <Num size="xs">{fmt(portionKcal(item, item.portion_g))}</Num>
      {selected === undefined ? <Icon name="chevron-right" size={16} color={c.text3} strokeWidth={2.2} /> : null}
    </Pressable>
  );
}

function DraftRow({ draft, first, onChange }: { draft: Draft; first: boolean; onChange: (p: Partial<Draft>) => void }) {
  const c = useTheme();
  const { food, grams, include } = draft;
  const unit = food.unit;
  const base = food.servings[0]?.grams ?? 100;
  const stepG = unit ? unit.grams / 2 : Math.max(5, Math.round(base / 4 / 5) * 5);
  const amount = unit ? `${countLabel(grams / unit.grams, unit.name)} · ${fmt(grams)} g` : `${fmt(grams)} g`;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.sm,
        minHeight: 64,
        paddingVertical: 8,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: c.line,
        opacity: include ? 1 : 0.4,
      }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T numberOfLines={2}>{food.name}</T>
        <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
          Usually {amount} · {fmt((food.per100g.kcal * grams) / 100)} kcal
        </T>
      </View>
      {include ? (
        <>
          <IconButton glyph="−" label={`Smaller usual portion of ${food.name}`} size={32} disabled={grams - stepG <= 0} onPress={() => onChange({ grams: grams - stepG })} />
          <IconButton glyph="+" label={`Bigger usual portion of ${food.name}`} size={32} onPress={() => onChange({ grams: grams + stepG })} />
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={include ? `Leave out ${food.name}` : `Put back ${food.name}`}
        onPress={() => onChange({ include: !include })}
        style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        {include ? (
          <Icon name="close" size={16} color={c.text3} strokeWidth={2.4} />
        ) : (
          <T color={c.accentText} style={{ fontSize: 13, fontWeight: '700' }}>
            Undo
          </T>
        )}
      </Pressable>
    </View>
  );
}
