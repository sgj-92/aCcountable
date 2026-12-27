import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';

import { FoodSearch } from '@/components/food-search';
import { Icon } from '@/components/icon';
import { MealPicker } from '@/components/meal-picker';
import { PressableScale } from '@/components/pressable-scale';
import { DayField } from '@/components/day-field';
import { minutesOf, TimeField } from '@/components/time-field';
import { CountStepper, GramsField, Overline, ServingChips, SourceBadge } from '@/components/sheet';
import { Button, Card, ErrorText, Field, fmt, Loading, Num, Row, Screen, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useCountUp } from '@/hooks/use-count-up';
import { useFastingWindow, useMealSlots, useProfile } from '@/hooks/use-profile';
import { useTheme } from '@/hooks/use-theme';
import {
  addFood,
  addFoodEntry,
  deleteFood,
  getFood,
  recentFoods,
  updateFood,
  type FoodEntry,
  type Meal,
  type NewFoodEntry,
} from '@/lib/api';
import { formatDay, isValidISODate, today } from '@/lib/dates';
import { countLabel, estimateFoods, per100gFromEntry, scale, type FoodResult, type Per100g } from '@/lib/foods';
import { slotForMinutes, SLOT_KEYS } from '@/lib/meals';
import { formatClock } from '@/lib/fasting';
import { listPantry, pantryFromFood, savePantryItems, type PantryItem } from '@/lib/pantry';
import { addEntriesToPantry } from '@/lib/pantry-notice';
import { kcalFromMacros } from '@/lib/nutrition';

const isMeal = (m: unknown): m is Meal => typeof m === 'string' && (SLOT_KEYS as readonly string[]).includes(m);
const parse = (s: string) => (s.trim() === '' ? 0 : Number(s.replace(',', '.')));

/** A food whose values scale with weight. */
interface Basis {
  name: string;
  brand: string | null;
  detail: string | null;
  source: FoodEntry['source'];
  ref: string | null;
  per100g: Per100g;
  servings: { label: string; grams: number }[];
  incomplete: boolean;
  /** Estimated by the AI rather than taken from a database. */
  ai?: boolean;
  /** Countable food: log by pieces, grams are an estimate. */
  unit?: { name: string; grams: number };
  /** Came from the pantry. */
  pantry?: boolean;
}

type Mode = 'search' | 'weigh' | 'manual';

const basisFromResult = (f: FoodResult): Basis => ({
  name: f.name,
  brand: f.brand,
  detail: f.source === 'ai' ? null : f.detail,
  // AI estimates are saved as your own entry.
  source: f.source === 'ai' ? 'manual' : f.source,
  ref: f.source === 'ai' ? null : f.ref,
  ai: f.source === 'ai' && !f.pantryId,
  pantry: !!f.pantryId,
  unit: f.unit,
  per100g: f.per100g,
  servings: f.servings,
  incomplete: f.incomplete,
});

const basisFromEntry = (e: FoodEntry): Basis | null => {
  const per100g = per100gFromEntry(e);
  if (!per100g) return null;
  return {
    name: e.name,
    brand: null,
    detail: null,
    source: e.source,
    ref: e.source_ref,
    per100g,
    servings: [],
    incomplete: false,
  };
};

export default function FoodEditor() {
  const c = useTheme();
  const params = useLocalSearchParams<{
    id?: string;
    date?: string;
    meal?: string;
    diary?: string;
    pantry?: string;
    /** Minutes after midnight the food was eaten (from a time group on Today). */
    time?: string;
    /** Building a meal: what's logged joins this group (id and name). */
    group?: string;
    groupName?: string;
    /** A food to search for straight away (from a meal listed on the Plan tab). */
    q?: string;
  }>();
  // Opened from the Pantry: weighing a food saves it to the pantry instead of logging it.
  const forPantry = params.pantry === '1';
  // On a diary-only day calories are optional: a name is enough to keep a record.
  const diaryOnly = params.diary === '1';
  const id = params.id;

  const [loaded, setLoaded] = useState(!id);
  const [mode, setMode] = useState<Mode>(id ? 'manual' : 'search');
  const [date, setDate] = useState(params.date && isValidISODate(params.date) ? params.date : today());
  const [meal, setMeal] = useState<Meal>(isMeal(params.meal) ? params.meal : 'snack');
  const [source, setSource] = useState<FoodEntry['source']>('manual');
  const [sourceRef, setSourceRef] = useState<string | null>(null);

  // weigh mode
  const [basis, setBasis] = useState<Basis | null>(null);
  const [grams, setGrams] = useState('100');

  // manual mode
  const [name, setName] = useState('');
  const [serving, setServing] = useState('');
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [manualGrams, setManualGrams] = useState('');

  const [recent, setRecent] = useState<FoodEntry[]>([]);
  const [pantry, setPantry] = useState<PantryItem[]>([]);
  const [savedToPantry, setSavedToPantry] = useState(false);
  const [logged, setLogged] = useState<{ id: string; label: string } | null>(null);
  const [triedSave, setTriedSave] = useState(false);
  const [aiFilling, setAiFilling] = useState(false);
  const slots = useMealSlots();
  const { profile } = useProfile();
  const fastingWindow = useFastingWindow();
  const timeMode = profile?.meal_mode === 'time';
  // When it was eaten: empty means now (when it's logged).
  const [timeText, setTimeText] = useState(() => {
    const t = Number(params.time);
    return params.time && Number.isFinite(t) ? formatClock(t) : '';
  });
  const eatenAt = minutesOf(timeText);
  // By-time meals: the meal follows the time eaten.
  const logMeal: Meal = timeMode
    ? slotForMinutes(slots, eatenAt ?? new Date().getHours() * 60 + new Date().getMinutes(), fastingWindow)
    : meal;
  const groupFields = params.group ? { group_id: params.group, group_name: params.groupName || 'Meal' } : {};
  const timeFields = { meal: logMeal, eaten_at: eatenAt, ...groupFields };
  const isToday = date === today();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (id) {
      getFood(id).then(
        (f) => {
          setDate(f.date);
          setMeal(f.meal);
          if (f.eaten_at != null) setTimeText(formatClock(f.eaten_at));
          setSource(f.source);
          setSourceRef(f.source_ref);
          const b = basisFromEntry(f);
          if (b) {
            setBasis(b);
            setGrams(String(f.grams));
            setMode('weigh');
          } else {
            fillManual(f);
          }
          setLoaded(true);
        },
        (e) => setError(e instanceof Error ? e.message : String(e)),
      );
    } else {
      recentFoods().then(setRecent, () => {});
      listPantry().then(setPantry, () => {});
    }
  }, [id]);

  function fillManual(f: Pick<FoodEntry, 'name' | 'serving' | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'grams'>) {
    setName(f.name);
    setServing(f.serving ?? '');
    setKcal(String(f.kcal));
    setProtein(String(f.protein_g));
    setCarbs(String(f.carbs_g));
    setFat(String(f.fat_g));
    setManualGrams(f.grams ? String(f.grams) : '');
  }

  function chooseResult(f: FoodResult) {
    const b = basisFromResult(f);
    setBasis(b);
    setSource(b.source);
    setSourceRef(b.ref);
    setGrams(String(f.servings[0]?.grams ?? 100));
    setMode('weigh');
    setError(null);
  }

  function chooseRecent(f: FoodEntry) {
    setSource(f.source);
    setSourceRef(f.source_ref);
    const b = basisFromEntry(f);
    if (b) {
      setBasis(b);
      setGrams(String(f.grams));
      setMode('weigh');
    } else {
      fillManual(f);
      setMode('manual');
    }
  }

  // ── weigh mode values ──
  const g = parse(grams);
  const gramsInvalid = !Number.isFinite(g) || g <= 0 || g > 10000 ? 'Enter a weight in grams' : null;
  const weighed = basis && !gramsInvalid ? scale(basis.per100g, g) : null;

  function switchToManual() {
    if (basis && weighed) {
      fillManual({
        name: basis.brand ? `${basis.name} · ${basis.brand}` : basis.name,
        serving: `${fmt(g)} g`,
        kcal: weighed.kcal,
        protein_g: weighed.protein_g,
        carbs_g: weighed.carbs_g,
        fat_g: weighed.fat_g,
        grams: g,
      });
    }
    setMode('manual');
  }

  // ── manual mode values ──
  const values = { kcal: parse(kcal), p: parse(protein), c: parse(carbs), f: parse(fat), g: parse(manualGrams) };
  const fromMacros = kcalFromMacros(values.p, values.c, values.f);
  const manualInvalid = !name.trim()
    ? 'Give it a name'
    : !diaryOnly && kcal.trim() === '' && fromMacros === 0
      ? 'Enter calories or macros'
      : Object.values(values).some((v) => !Number.isFinite(v) || v < 0) || values.g > 10000
        ? 'Numbers must be zero or more'
        : null;

  async function save() {
    let entry: Omit<NewFoodEntry, 'ai_confidence'>;
    if (mode === 'weigh') {
      if (!basis || !weighed) return;
      const fullName = basis.brand ? `${basis.name} · ${basis.brand}` : basis.name;
      entry = {
        date,
        ...timeFields,
        name: fullName.slice(0, 200),
        serving: basis.unit
          ? `${countLabel(g / basis.unit.grams, basis.unit.name)} · about ${fmt(g)} g`
          : basis.ai
            ? `about ${fmt(g)} g`
            : `${fmt(g)} g`,
        ...weighed,
        grams: Math.round(g * 10) / 10,
        source,
        source_ref: sourceRef,
      };
    } else {
      if (manualInvalid) return;
      entry = {
        date,
        ...timeFields,
        name: name.trim().slice(0, 200),
        serving: serving.trim() || null,
        // If only macros were entered, derive kcal from them.
        kcal: Math.round(kcal.trim() === '' ? fromMacros : values.kcal),
        protein_g: values.p,
        carbs_g: values.c,
        fat_g: values.f,
        grams: values.g > 0 ? values.g : null,
        // Hand-edited values are no longer the database's numbers.
        source: source === 'photo' ? 'photo' : 'manual',
        source_ref: source === 'photo' ? null : sourceRef,
      };
    }
    setBusy(true);
    setError(null);
    try {
      if (id) await updateFood(id, entry);
      else await addFood([{ ...entry, ai_confidence: null }]);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  function remove() {
    if (!id) return;
    Alert.alert('Delete entry?', basis?.name ?? name, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFood(id);
            router.back();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  }

  /** Editing a diary food by its values: saves it as it stands to the pantry, as the usual portion for this meal. */
  async function manualToPantry() {
    if (manualInvalid) return;
    setError(null);
    try {
      const saved = await addEntriesToPantry([
        {
          name: name.trim(),
          meal,
          kcal: kcal.trim() === '' ? fromMacros : values.kcal,
          protein_g: values.p,
          carbs_g: values.c,
          fat_g: values.f,
          grams: values.g > 0 ? values.g : null,
          source,
          source_ref: sourceRef,
        },
      ]);
      if (saved) setSavedToPantry(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Saves the food being weighed to the pantry, with this amount as the usual portion for this meal. */
  async function saveToPantry(thenClose: boolean) {
    if (!basis || !Number.isFinite(g) || g <= 0) return;
    setBusy(true);
    setError(null);
    try {
      await savePantryItems([
        pantryFromFood(
          {
            id: '',
            source: basis.ai ? 'ai' : basis.source === 'usda' || basis.source === 'off' ? basis.source : 'ai',
            ref: basis.ref ?? '',
            name: basis.name,
            brand: basis.brand,
            detail: '',
            per100g: basis.per100g,
            servings: [],
            incomplete: false,
            unit: basis.unit,
          },
          g,
          meal,
        ),
      ]);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (thenClose) router.back();
      else setSavedToPantry(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** Logs an AI estimate straight away at the amount described, no weighing needed. */
  async function quickAddAi(f: FoodResult) {
    setError(null);
    const g = f.servings[0]?.grams ?? 100;
    const v = scale(f.per100g, g);
    const amount = f.unit ? countLabel(g / f.unit.grams, f.unit.name) : null;
    try {
      const newId = await addFoodEntry({
        date,
        ...timeFields,
        name: f.name.slice(0, 200),
        serving: amount ? `${amount} · about ${fmt(g)} g` : `about ${fmt(g)} g`,
        ...v,
        grams: Math.round(g * 10) / 10,
        source: 'manual',
        source_ref: null,
        ai_confidence: null,
      });
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setLogged({ id: newId, label: `${amount ?? f.name} · ${fmt(v.kcal)} kcal` });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Fills the manual form from an AI estimate of the typed name (and serving, if given). */
  async function fillWithAi() {
    const description = [name.trim(), serving.trim()].filter(Boolean).join(', ');
    if (description.length < 2) return;
    setAiFilling(true);
    setError(null);
    try {
      const [first] = await estimateFoods(description);
      if (!first) {
        setError('The AI couldn’t estimate that. Try describing it differently.');
        return;
      }
      const typed = parse(manualGrams);
      const g = Number.isFinite(typed) && typed > 0 ? typed : (first.servings[0]?.grams ?? 100);
      const v = scale(first.per100g, g);
      setKcal(String(v.kcal));
      setProtein(String(v.protein_g));
      setCarbs(String(v.carbs_g));
      setFat(String(v.fat_g));
      if (!(typed > 0)) setManualGrams(String(g));
      if (!serving.trim()) setServing(`${fmt(g)} g`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAiFilling(false);
    }
  }

  async function quickLog(f: FoodEntry) {
    setError(null);
    try {
      const { id: _id, created_at: _created, ...rest } = f;
      const newId = await addFoodEntry({ ...rest, date, group_id: null, group_name: null, position: null, ...timeFields });
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setLogged({ id: newId, label: `${f.name} · ${fmt(f.kcal)} kcal` });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function undoQuickLog() {
    if (!logged) return;
    const was = logged;
    setLogged(null);
    try {
      await deleteFood(was.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  if (!loaded) {
    return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  }

  // By time: "Add to log" (or "… at 13:30"); otherwise the meal's name.
  const mealLabel = timeMode
    ? eatenAt != null
      ? `log at ${formatClock(eatenAt)}`
      : 'log'
    : (slots.find((s) => s.key === meal)?.label ?? 'log');
  // The pantry keeps foods by meal, even when you log by time.
  const pantryLabel = `Save to pantry as my usual ${slots.find((s) => s.key === meal)?.label ?? 'meal'} portion`;
  const per = basis?.per100g;

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: forPantry ? 'Add to pantry' : id ? 'Edit food' : isToday ? 'Add food' : `Add food · ${formatDay(date)}` }} />
      {timeMode ? null : <MealPicker value={meal} onChange={setMeal} />}
      {id ? <DayField value={date} onChange={setDate} /> : null}
      {forPantry ? null : <TimeField value={timeText} onChange={setTimeText} {...(id ? { emptyLabel: 'When logged' } : {})} />}

      {logged ? (
        <Row
          style={{ backgroundColor: c.goodBg, borderRadius: Radius.md, paddingLeft: Spacing.lg, minHeight: 48 }}
          gap={Spacing.sm}>
          <Icon name="check" size={16} color={c.accentText} strokeWidth={2.6} />
          <T style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>
            Logged {logged.label}
          </T>
          <Button title="Undo" variant="ghost" size="S" onPress={undoQuickLog} />
          <Button title="Done" variant="ghost" size="S" onPress={() => router.back()} />
        </Row>
      ) : null}

      {mode === 'search' ? (
        <>
          <FoodSearch
            onSelect={chooseResult}
            onQuickAdd={forPantry ? undefined : quickAddAi}
            pantry={forPantry ? undefined : pantry}
            meal={meal}
            initialQuery={params.q}
            onScanPhoto={
              forPantry
                ? undefined
                : () =>
                    // The photo goes to the same day, time (and meal or group) as this would have.
                    router.replace({
                      pathname: '/scan',
                      params: {
                        date,
                        meal: logMeal,
                        ...(eatenAt != null ? { time: String(eatenAt) } : {}),
                        ...(params.group ? { group: params.group, groupName: params.groupName || 'Meal' } : {}),
                      },
                    })
            }
            onScanLabel={(barcode) =>
              // Reading a label logs to the same day, time and meal (or saves to the Pantry).
              router.replace({
                pathname: '/scan-label',
                params: {
                  date,
                  meal: logMeal,
                  ...(eatenAt != null ? { time: String(eatenAt) } : {}),
                  ...(params.group ? { group: params.group, groupName: params.groupName || 'Meal' } : {}),
                  ...(barcode ? { barcode } : {}),
                  ...(forPantry ? { pantry: '1' } : {}),
                },
              })
            }
          />
          <Button title="Enter manually" variant="ghost" onPress={() => setMode('manual')} />
          <Button
            title="Log several foods at once with AI"
            variant="ghost"
            onPress={() => router.replace({ pathname: '/log-day', params: { date } })}
            style={{ marginTop: -Spacing.sm }}
          />
          {recent.length > 0 ? (
            <View style={{ gap: Spacing.sm }}>
              <Overline>Recent</Overline>
              <Card style={{ gap: 0, paddingVertical: 4, paddingRight: 4, borderRadius: 22 }}>
                {recent.map((f, i) => (
                  <Row
                    key={f.id}
                    gap={Spacing.sm}
                    style={{ minHeight: 56, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.line }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${f.name}, ${fmt(f.kcal)} kcal. Choose amount`}
                      onPress={() => chooseRecent(f)}
                      style={{ flex: 1, paddingVertical: 10, gap: 2 }}>
                      <T numberOfLines={1}>{f.name}</T>
                      {f.serving ? <T variant="footnote">{f.serving}</T> : null}
                    </Pressable>
                    <Num size="xs">{fmt(f.kcal)}</Num>
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`Log ${f.name} again to ${mealLabel}`}
                      onPress={() => quickLog(f)}
                      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                      <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="plus" size={16} color={c.accentText} strokeWidth={2.4} />
                      </View>
                    </PressableScale>
                  </Row>
                ))}
              </Card>
            </View>
          ) : null}
        </>
      ) : null}

      {mode === 'weigh' && basis && per ? (
        <>
          {!id ? (
            <Pressable accessibilityRole="button" onPress={() => setMode('search')} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
              <Row gap={2}>
                <Icon name="chevron-left" size={18} color={c.accentText} strokeWidth={2.4} />
                <T color={c.accentText} style={{ fontWeight: '600' }}>
                  Back to search
                </T>
              </Row>
            </Pressable>
          ) : null}
          <View style={{ gap: 4 }}>
            <T variant="title" style={{ fontSize: 20, lineHeight: 25 }}>
              {basis.name}
            </T>
            <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
              <SourceBadge label={basis.pantry ? 'Pantry' : basis.ai ? 'AI estimate' : SOURCE_LABEL[basis.source]} />
              <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                {[basis.brand, basis.detail].filter(Boolean).join(' · ')}
                {basis.brand || basis.detail ? ' · ' : ''}per 100 g: {fmt(per.kcal)} kcal
              </T>
            </Row>
            {basis.incomplete ? (
              <Row gap={4}>
                <Icon name="warn" size={14} color={c.warn} strokeWidth={2.2} />
                <T variant="footnote" color={c.warn} style={{ flex: 1 }}>
                  Some values were missing from the source and are counted as 0.
                </T>
              </Row>
            ) : null}
          </View>
          {basis.unit ? (
            <CountStepper
              unit={basis.unit}
              grams={Number.isFinite(g) ? g : 0}
              onChange={(next) => setGrams(String(Math.round(next * 10) / 10))}
            />
          ) : null}
          {basis.ai ? (
            <T variant="footnote" style={{ paddingHorizontal: 4 }}>
              {basis.unit ? 'Weight is estimated. ' : ''}Weighed it? Enter the grams; otherwise just add it.
            </T>
          ) : null}
          <GramsField value={grams} onChangeText={setGrams} autoFocus={!id && !basis.ai} height={basis.ai ? 64 : 80} />
          <ServingChips
            grams={g}
            onPick={(v) => {
              if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
              setGrams(String(v));
            }}
            options={[
              ...basis.servings.map((s) => ({ label: `${s.label} · ${fmt(s.grams)} g`, grams: s.grams })),
              ...(basis.servings.some((s) => s.grams === 100) ? [] : [{ label: '100 g', grams: 100 }]),
            ]}
          />
          {weighed ? <LiveMacros kcal={weighed.kcal} p={weighed.protein_g} c={weighed.carbs_g} f={weighed.fat_g} /> : null}
          <ErrorText message={gramsInvalid ?? error} />
          {forPantry ? (
            <Button
              title={`Save to pantry · usually ${basis.unit && Number.isFinite(g) ? countLabel(g / basis.unit.grams, basis.unit.name) : `${fmt(g)} g`}`}
              size="L"
              onPress={() => saveToPantry(true)}
              loading={busy}
              disabled={!!gramsInvalid}
            />
          ) : (
            <Button
              title={
                id
                  ? 'Save changes'
                  : basis.unit && Number.isFinite(g)
                    ? `Add ${countLabel(g / basis.unit.grams, basis.unit.name)} to ${mealLabel}`
                    : `Add ${fmt(g)} g to ${mealLabel}`
              }
              size="L"
              onPress={save}
              loading={busy}
              disabled={!!gramsInvalid}
            />
          )}
          {!forPantry && !basis.pantry ? (
            <Button
              title={savedToPantry ? '✓ Saved to pantry' : pantryLabel}
              variant="ghost"
              onPress={() => saveToPantry(false)}
              disabled={savedToPantry || !!gramsInvalid}
            />
          ) : null}
          <Button title="Edit values directly" variant="ghost" onPress={switchToManual} />
        </>
      ) : null}

      {mode === 'manual' ? (
        <>
          {diaryOnly ? (
            <T variant="footnote">Diary-only day: calories are optional. A name is enough to keep a record.</T>
          ) : null}
          <Field label="Food" value={name} onChangeText={setName} placeholder="e.g. Homemade chilli" />
          <Button
            title={aiFilling ? 'Asking AI…' : 'Estimate calories with AI'}
            icon="✨"
            variant="secondary"
            onPress={fillWithAi}
            loading={aiFilling}
            disabled={name.trim().length < 2}
          />
          <Row gap={Spacing.sm} style={{ alignItems: 'flex-start' }}>
            <Field style={{ flex: 2 }} label="Serving · optional" value={serving} onChangeText={setServing} placeholder="e.g. 1 bowl" />
            <Field style={{ flex: 1 }} label="Weight g" value={manualGrams} onChangeText={setManualGrams} keyboardType="decimal-pad" />
          </Row>
          <Row gap={Spacing.sm} style={{ alignItems: 'flex-start' }}>
            <Field
              style={{ flex: 1 }}
              label="Calories kcal"
              value={kcal}
              onChangeText={setKcal}
              keyboardType="decimal-pad"
              error={triedSave && manualInvalid === 'Enter calories or macros' ? manualInvalid : null}
            />
            <Field style={{ flex: 1 }} label="Protein g" value={protein} onChangeText={setProtein} keyboardType="decimal-pad" />
          </Row>
          <Row gap={Spacing.sm} style={{ alignItems: 'flex-start' }}>
            <Field style={{ flex: 1 }} label="Carbs g" value={carbs} onChangeText={setCarbs} keyboardType="decimal-pad" />
            <Field style={{ flex: 1 }} label="Fat g" value={fat} onChangeText={setFat} keyboardType="decimal-pad" />
          </Row>
          {fromMacros > 0 ? (
            <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
              <T variant="footnote" style={{ flex: 1 }}>
                Macros add up to {fmt(fromMacros)} kcal
                {kcal.trim() !== '' && Math.abs(fromMacros - values.kcal) > Math.max(30, values.kcal * 0.15)
                  ? ', which differs from the calories entered.'
                  : '.'}
              </T>
              {Math.round(fromMacros) !== Math.round(values.kcal) ? (
                <Button title={`Use ${fmt(fromMacros)}`} variant="secondary" size="S" onPress={() => setKcal(String(Math.round(fromMacros)))} />
              ) : null}
            </Row>
          ) : null}
          {source === 'photo' ? <T variant="footnote">Estimated from a photo. Adjust if it looks off.</T> : null}
          {manualGrams.trim() ? (
            <T variant="footnote">With a weight saved, you can re-weigh this food next time you log it.</T>
          ) : null}
          <ErrorText message={triedSave && manualInvalid && manualInvalid !== 'Enter calories or macros' ? manualInvalid : error} />
          <Button
            title={id ? 'Save changes' : `Add to ${mealLabel}`}
            size="L"
            onPress={() => {
              setTriedSave(true);
              save();
            }}
            loading={busy}
          />
          {id ? (
            <Button
              title={savedToPantry ? '✓ Saved to pantry' : pantryLabel}
              variant="ghost"
              onPress={manualToPantry}
              disabled={savedToPantry || !!manualInvalid || busy}
            />
          ) : (
            <Button title="Search the food database" variant="ghost" onPress={() => setMode('search')} />
          )}
        </>
      ) : null}

      {id ? <Button title="Delete entry" variant="ghost" onPress={remove} style={{ alignSelf: 'center' }} /> : null}
    </Screen>
  );
}

const SOURCE_LABEL: Record<FoodEntry['source'], string> = {
  usda: 'USDA',
  off: 'Open Food Facts',
  photo: 'Photo estimate',
  manual: 'Your entry',
};

function LiveMacros({ kcal, p, c: carbs, f }: { kcal: number; p: number; c: number; f: number }) {
  const c = useTheme();
  const shown = useCountUp(kcal, 200);
  const dot = (color: string, label: string, v: number) => (
    <Row gap={5}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <T variant="footnote" color={c.text} style={{ fontVariant: ['tabular-nums'] }}>
        {label} {fmt(v)} g
      </T>
    </Row>
  );
  return (
    <Card style={{ borderRadius: Radius.lg, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: Spacing.lg }}>
      <View>
        <Num size="m" style={{ fontSize: 24, lineHeight: 28 }}>
          {fmt(shown)}
        </Num>
        <T variant="caption" style={{ fontWeight: '400' }}>
          kcal
        </T>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md }}>
        {dot(c.protein, 'P', p)}
        {dot(c.carbs, 'C', carbs)}
        {dot(c.fat, 'F', f)}
      </View>
    </Card>
  );
}
