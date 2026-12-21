import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { MealPicker } from '@/components/meal-picker';
import { minutesOf, TimeField } from '@/components/time-field';
import { PressableScale } from '@/components/pressable-scale';
import { ConfidenceDot, FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Card, ErrorText, Field, fmt, Num, Row, Segmented, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useCountUp } from '@/hooks/use-count-up';
import { useMealSlots, useProfile } from '@/hooks/use-profile';
import { useTheme } from '@/hooks/use-theme';
import { addFood, type Meal, type NewFoodEntry } from '@/lib/api';
import { deletePlanItems } from '@/lib/plans';
import { isValidISODate, today } from '@/lib/dates';
import { formatClock, parseClock } from '@/lib/fasting';
import { SLOT_KEYS, slotForMinutes } from '@/lib/meals';
import { analyzeFood, MAX_SCAN_PHOTOS, prepareImage, type ScanResult, type ScanTurn } from '@/lib/scan';
import { motion } from '@/lib/motion';

interface EditableItem {
  include: boolean;
  name: string;
  portion: string;
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  /** AI-estimated weight, kept so photo entries can be re-weighed later. */
  grams: number;
  confidence: 'low' | 'medium' | 'high';
}

const PORTIONS = [
  { label: '¼', value: 0.25 },
  { label: '½', value: 0.5 },
  { label: '¾', value: 0.75 },
  { label: 'All', value: 1 },
  { label: '1½', value: 1.5 },
  { label: '2×', value: 2 },
];

const toEditable = (r: ScanResult): EditableItem[] =>
  r.items.map((i) => ({
    include: true,
    name: i.name,
    portion: `${i.portion}${i.grams ? ` (~${Math.round(i.grams)} g)` : ''}`,
    kcal: String(Math.round(i.kcal)),
    protein: String(Math.round(i.protein_g)),
    carbs: String(Math.round(i.carbs_g)),
    fat: String(Math.round(i.fat_g)),
    grams: i.grams,
    confidence: i.confidence,
  }));

const n = (s: string) => {
  const v = Number(s.replace(',', '.'));
  return Number.isFinite(v) && v >= 0 ? v : 0;
};
const round1 = (v: number) => Math.round(v * 10) / 10;
const totalKcal = (r: ScanResult) => r.items.reduce((s, i) => s + i.kcal, 0);
/** The AI's notes as one assumption per line. */
const assumptionsOf = (notes: string) =>
  notes
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

type Stage = 'preparing' | 'sending' | 'estimating';

export default function ScanScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{
    date?: string;
    meal?: string;
    /** Opened from a planned meal: the plan rows this photo replaces, what they were, and their kcal. */
    replace?: string;
    planned?: string;
    plannedKcal?: string;
    /** Minutes after midnight it was eaten (from a time group on Today). */
    time?: string;
    /** Building a meal: what's scanned joins this group (id and name). */
    group?: string;
    groupName?: string;
  }>();
  const groupFields = params.group ? { group_id: params.group, group_name: params.groupName || 'Meal' } : {};
  const eatenAt = params.time && Number.isFinite(Number(params.time)) ? Number(params.time) : null;
  const { profile } = useProfile();
  const timeMode = profile?.meal_mode === 'time';
  const replaceIds = (params.replace ?? '').split(',').filter(Boolean);
  const plannedKcal = Number(params.plannedKcal) || 0;
  // The plan as a guide for the AI; the photo (and anything you type) wins.
  const planHint = params.planned
    ? `I planned this meal as: ${params.planned}. Use that only as a guide to what and how much; the photo shows what I'm actually eating.`
    : '';
  const date = params.date && isValidISODate(params.date) ? params.date : today();
  const slots = useMealSlots();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const insets = useSafeAreaInsets();

  // The photos of this meal (several: angles, a side, a drink, the label), in the order picked.
  const [photos, setPhotos] = useState<string[]>([]);
  const photo = photos[0] ?? null;
  const [note, setNote] = useState('');
  const [stage, setStage] = useState<Stage | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  // The photos as sent to the AI (prepared once, reused for follow-ups), and the conversation so far.
  const [prepared, setPrepared] = useState<string[] | null>(null);
  const [turns, setTurns] = useState<ScanTurn[]>([]);
  const [reply, setReply] = useState('');
  // While typing a correction, the Add bar is hidden so it can't sit over the text box.
  const [replyFocused, setReplyFocused] = useState(false);
  // The note box before estimating: like the reply box, the footer button would sit on top of it
  // above the keyboard, so it steps aside while you type (Done brings it back).
  const [noteFocused, setNoteFocused] = useState(false);
  const [refining, setRefining] = useState(false);
  const [items, setItems] = useState<EditableItem[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  // When it was eaten (empty = now) and, unless you pick one, the meal follows that time.
  const [timeText, setTimeText] = useState(eatenAt != null ? formatClock(eatenAt) : '');
  const [timeFocused, setTimeFocused] = useState(false);
  const typing = replyFocused || noteFocused || timeFocused;
  const [pickedMeal, setPickedMeal] = useState<Meal | null>(null);
  const [showMeals, setShowMeals] = useState(false);
  const typedMinutes = minutesOf(timeText);
  const timeInvalid = timeText.trim() !== '' && typedMinutes == null;
  const windowStart = parseClock(profile?.eating_window_start);
  const windowEnd = parseClock(profile?.eating_window_end);
  const fastingWindow = windowStart != null && windowEnd != null ? { startMin: windowStart, endMin: windowEnd } : null;
  const startMeal: Meal = (SLOT_KEYS as readonly string[]).includes(params.meal ?? '') ? (params.meal as Meal) : 'snack';
  const byTime = typedMinutes != null && typedMinutes !== eatenAt;
  const meal: Meal =
    pickedMeal ??
    (byTime ? (slotForMinutes(slots, typedMinutes!, fastingWindow) as Meal) : startMeal);
  const [portion, setPortion] = useState(1);
  const [combine, setCombine] = useState<'items' | 'one'>('items');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** A new set of photos: any estimate so far is for the old ones, so it starts again. */
  function setMealPhotos(next: string[]) {
    setPhotos(next.slice(0, MAX_SCAN_PHOTOS));
    setResult(null);
    setItems([]);
    setPrepared(null);
    setTurns([]);
    setReply('');
    setEditing(null);
  }

  /** Takes or picks photos and adds them to the meal's (or, with `fresh`, starts over with them). */
  async function pick(source: 'camera' | 'library', fresh = false) {
    setError(null);
    const room = fresh ? MAX_SCAN_PHOTOS : MAX_SCAN_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`Up to ${MAX_SCAN_PHOTOS} photos of one meal.`);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', quality: 0.8 };
    if (source === 'library' && room > 1) Object.assign(options, { allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true });
    let res: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera access needed', 'Enable camera access in Settings to scan meals.');
        return;
      }
      res = await ImagePicker.launchCameraAsync(options);
    } else {
      res = await ImagePicker.launchImageLibraryAsync(options);
    }
    if (!res.canceled && res.assets.length) {
      const uris = res.assets.map((a) => a.uri);
      setMealPhotos(fresh ? uris : [...photos, ...uris]);
    }
  }

  /** What you typed, plus the planned meal when scanning instead of the plan (the AI takes 500 characters). */
  const aiNote = () => [note.trim(), planHint].filter(Boolean).join('\n').slice(0, 500);

  async function analyse() {
    if (!photos.length) return;
    setError(null);
    try {
      setStage('preparing');
      const b64 = prepared ?? (await Promise.all(photos.map(prepareImage)));
      setPrepared(b64);
      setStage('sending');
      const pending = analyzeFood(b64, aiNote());
      setStage('estimating');
      const r = await pending;
      if (!r.is_food || r.items.length === 0) {
        setError("That doesn't look like food. Try another photo, or add the meal manually.");
        return;
      }
      setResult(r);
      setItems(toEditable(r));
      setPortion(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStage(null);
    }
  }

  /** The estimate as it stands now, including any numbers edited by hand. */
  function currentEstimate(): ScanResult {
    return {
      ...result!,
      items: items
        .filter((i) => i.include && i.name.trim())
        .map((i) => ({
          name: i.name.trim(),
          portion: i.portion,
          grams: i.grams,
          kcal: n(i.kcal),
          protein_g: n(i.protein),
          carbs_g: n(i.carbs),
          fat_g: n(i.fat),
          confidence: i.confidence,
        })),
    };
  }

  async function refine() {
    if (!result || !prepared || !reply.trim()) return;
    setRefining(true);
    setError(null);
    const next = [...turns, { previous: currentEstimate(), reply: reply.trim() }];
    try {
      const r = await analyzeFood(prepared, aiNote(), next);
      if (r.items.length === 0) {
        setError('The updated estimate came back empty. Try rephrasing, or edit the items directly.');
        return;
      }
      setTurns(next);
      setResult(r);
      setItems(toEditable(r));
      setEditing(null);
      setReply('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefining(false);
    }
  }

  const update = (idx: number, patch: Partial<EditableItem>) =>
    setItems(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));

  const included = items.filter((i) => i.include && i.name.trim());
  const totals = included.reduce(
    (t, i) => ({
      kcal: t.kcal + n(i.kcal) * portion,
      p: t.p + n(i.protein) * portion,
      c: t.c + n(i.carbs) * portion,
      f: t.f + n(i.fat) * portion,
      g: t.g + (i.grams || 0) * portion,
    }),
    { kcal: 0, p: 0, c: 0, f: 0, g: 0 },
  );
  const shownKcal = useCountUp(totals.kcal, 300);
  const mealLabel = slots.find((s) => s.key === meal)?.label ?? 'log';

  async function save() {
    if (!result || included.length === 0) return;
    setSaving(true);
    setError(null);
    const worst = included.some((i) => i.confidence === 'low')
      ? 'low'
      : included.some((i) => i.confidence === 'medium')
        ? 'medium'
        : 'high';
    const portionNote = portion !== 1 ? ` × ${PORTIONS.find((p) => p.value === portion)?.label ?? portion}` : '';
    const entries: NewFoodEntry[] =
      combine === 'one'
        ? [
            {
              date,
              meal,
              eaten_at: typedMinutes,
              name: result.meal_name || 'Meal',
              serving: `${included.length} items${portionNote}`,
              kcal: Math.round(totals.kcal),
              protein_g: round1(totals.p),
              carbs_g: round1(totals.c),
              fat_g: round1(totals.f),
              grams: totals.g > 0 ? round1(totals.g) : null,
              source: 'photo',
              source_ref: null,
              ai_confidence: worst,
              ...groupFields,
            },
          ]
        : included.map((i) => ({
            date,
            meal,
            eaten_at: typedMinutes,
            name: i.name.trim(),
            serving: `${i.portion}${portionNote}`.trim() || null,
            kcal: Math.round(n(i.kcal) * portion),
            protein_g: round1(n(i.protein) * portion),
            carbs_g: round1(n(i.carbs) * portion),
            fat_g: round1(n(i.fat) * portion),
            grams: i.grams > 0 ? round1(i.grams * portion) : null,
            source: 'photo',
            source_ref: null,
            ai_confidence: i.confidence,
            ...groupFields,
          }));
    try {
      await addFood(entries);
      // Scanned instead of the plan: those planned foods are eaten (as this), so take them off.
      if (replaceIds.length && meal === params.meal) await deletePlanItems(replaceIds).catch(() => {});
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  // AI replies: what each of your corrections changed.
  const afterTurn = (i: number) => (i + 1 < turns.length ? turns[i + 1].previous : result);

  const footer = !photo ? null : !result ? (
    <Button
      title={stage ? 'Estimating…' : 'Estimate calories'}
      size="L"
      onPress={analyse}
      loading={!!stage}
    />
  ) : (
    <Button
      title={`Add ${fmt(totals.kcal)} kcal ${timeMode ? (typedMinutes != null ? `at ${formatClock(typedMinutes)}` : 'now') : `to ${mealLabel}`}`}
      size="L"
      onPress={save}
      loading={saving}
      disabled={included.length === 0 || timeInvalid}
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: Spacing.lg,
          paddingTop: Spacing.sm,
          paddingBottom: footer && !typing ? FOOTER_SPACE + Spacing.lg : insets.bottom + Spacing.xl,
          gap: Spacing.md,
        }}
        keyboardShouldPersistTaps="handled"
        // Clears the header, which the screen is laid out under from iOS 26 (see Screen).
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive">
        {!photo ? (
          <>
            <Card hero style={{ alignItems: 'center', paddingTop: Spacing.xxxl, paddingHorizontal: Spacing.xxl, paddingBottom: 28, gap: Spacing.md }}>
              <View style={{ width: 72, height: 72, borderRadius: 24, backgroundColor: c.accentBg, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="camera" size={34} color={c.accentText} strokeWidth={1.8} />
              </View>
              <T variant="title" style={{ textAlign: 'center' }}>
                Snap your meal
              </T>
              <T color={c.text2} style={{ textAlign: 'center', lineHeight: 21 }}>
                Shoot from above with the whole plate in frame. Cutlery or a hand in shot helps judge portion size.
              </T>
            </Card>
            {params.planned ? (
              <T variant="footnote" style={{ paddingHorizontal: Spacing.xs }}>
                Instead of your plan ({params.planned}). The AI uses the plan as a guide and checks it against the
                photo.
              </T>
            ) : null}
            <Button title="Take photo" size="L" onPress={() => pick('camera', true)} />
            <Button title="Choose from library" size="L" variant="secondary" onPress={() => pick('library', true)} />
            <T variant="footnote" style={{ paddingHorizontal: Spacing.xs }}>
              More than one photo of the meal? Pick up to {MAX_SCAN_PHOTOS} together (other angles, a side, a drink, the
              label) and the AI reads them as one meal.
            </T>
          </>
        ) : (
          <>
            <PhotoView uri={photo} analysing={!!stage} />
            {photos.length > 1 || (!stage && !result) ? (
              <PhotoStrip
                photos={photos}
                onRemove={stage ? undefined : (i) => setMealPhotos(photos.filter((_, j) => j !== i))}
              />
            ) : null}
            {stage ? <Steps stage={stage} /> : null}
            {!stage && photos.length < MAX_SCAN_PHOTOS ? (
              <Row>
                <Button title="+ Take photo" variant="secondary" onPress={() => pick('camera')} style={{ flex: 1 }} />
                <Button title="+ From library" variant="secondary" onPress={() => pick('library')} style={{ flex: 1 }} />
              </Row>
            ) : null}
          </>
        )}

        {photo && !result && !stage ? (
          <Field
            label="Anything the photo can’t show? · Optional"
            placeholder="e.g. 200 g chicken, cooked in 1 tbsp olive oil"
            value={note}
            onChangeText={setNote}
            multiline
            onFocus={() => setNoteFocused(true)}
            onBlur={() => setNoteFocused(false)}
            returnKeyType="done"
            submitBehavior="blurAndSubmit"
          />
        ) : null}

        <ErrorText message={error} />

        {result ? (
          <>
            <Card hero style={{ gap: Spacing.md }}>
              <Row gap={Spacing.md}>
                {photo ? (
                  <View>
                    <Image source={{ uri: photo }} style={{ width: 56, height: 56, borderRadius: Radius.md }} contentFit="cover" />
                    {photos.length > 1 ? (
                      <View
                        style={{
                          position: 'absolute',
                          right: -6,
                          bottom: -6,
                          minWidth: 24,
                          height: 24,
                          borderRadius: 12,
                          paddingHorizontal: 6,
                          backgroundColor: c.accent,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}>
                        <Text style={{ color: c.onAccent, fontSize: 12, fontWeight: '700' }}>{photos.length}</Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
                <View style={{ flex: 1, gap: 2 }}>
                  <T variant="headline" numberOfLines={2}>
                    {result.meal_name}
                  </T>
                  <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                    P {fmt(totals.p)} · C {fmt(totals.c)} · F {fmt(totals.f)}
                  </T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Num size="m" style={{ fontSize: 26, lineHeight: 30 }}>
                    {fmt(shownKcal)}
                  </Num>
                  <T variant="caption" style={{ fontWeight: '400' }}>
                    kcal
                  </T>
                </View>
              </Row>
              {plannedKcal > 0 ? (
                <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
                  Your plan for this meal was ≈ {fmt(plannedKcal)} kcal
                  {Math.abs(totals.kcal - plannedKcal) < 15
                    ? ', about the same.'
                    : `: this is ${fmt(Math.abs(totals.kcal - plannedKcal))} kcal ${totals.kcal > plannedKcal ? 'more' : 'less'}.`}
                </T>
              ) : null}
              {result.notes ? (
                <View style={{ gap: 6 }}>
                  <Overline>What it assumed</Overline>
                  {assumptionsOf(result.notes).map((a, i) => (
                    <Row key={i} gap={Spacing.sm} style={{ alignItems: 'flex-start', paddingHorizontal: 4 }}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.info, marginTop: 7 }} />
                      <T style={{ flex: 1, fontSize: 14, lineHeight: 19 }}>{a}</T>
                    </Row>
                  ))}
                </View>
              ) : null}

              {turns.map((t, i) => {
                const after = afterTurn(i);
                const delta = after ? Math.round(totalKcal(after) - totalKcal(t.previous)) : 0;
                return (
                  <View key={i} style={{ gap: 6 }}>
                    <Bubble mine text={t.reply} />
                    <Bubble
                      text={
                        delta === 0
                          ? 'Updated. The total stayed the same.'
                          : `Updated: ${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))} kcal.`
                      }
                    />
                  </View>
                );
              })}

              <T variant="footnote">Got something wrong? Tell it, and it’ll update the estimate.</T>
              <Row gap={Spacing.sm} style={{ alignItems: 'flex-end' }}>
                <TextInput
                  value={reply}
                  onChangeText={setReply}
                  placeholder="e.g. no butter, rice was 150 g"
                  placeholderTextColor={c.text3}
                  selectionColor={c.accentLine}
                  multiline
                  accessibilityLabel="Reply to the estimate"
                  // The scroll view keeps the box above the keyboard by itself; scrolling to the end
                  // here jumped past it to the bottom of the page.
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                  returnKeyType="send"
                  submitBehavior="blurAndSubmit"
                  onSubmitEditing={() => {
                    if (reply.trim() && !refining) refine();
                  }}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    maxHeight: 120,
                    borderRadius: 24,
                    backgroundColor: c.raised,
                    color: c.text,
                    paddingHorizontal: Spacing.lg,
                    paddingTop: 13,
                    paddingBottom: 13,
                    fontSize: 16,
                  }}
                />
                <Button
                  title="Update"
                  onPress={refine}
                  loading={refining}
                  disabled={!reply.trim()}
                  style={{ height: 48, borderRadius: 24 }}
                />
              </Row>
            </Card>

            <Overline>Items</Overline>
            <Card style={{ paddingVertical: 4, gap: 0 }}>
              {items.map((it, idx) => (
                <ScanItemRow
                  key={idx}
                  item={it}
                  first={idx === 0}
                  portion={portion}
                  editing={editing === idx}
                  onToggleEdit={() => setEditing(editing === idx ? null : idx)}
                  onChange={(patch) => update(idx, patch)}
                />
              ))}
            </Card>

            <Overline>How much did you eat?</Overline>
            <Row gap={6}>
              {PORTIONS.map((p) => {
                const active = portion === p.value;
                return (
                  <PressableScale
                    key={p.label}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Portion ${p.label}`}
                    onPress={() => setPortion(p.value)}
                    style={{
                      flex: 1,
                      height: 36,
                      borderRadius: 18,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: active ? c.accent : c.raised,
                    }}>
                    <Text style={{ fontFamily: 'Archivo_700Bold', fontSize: 14, color: active ? c.onAccent : c.text }}>
                      {p.label}
                    </Text>
                  </PressableScale>
                );
              })}
            </Row>

            <Overline>When</Overline>
            <TimeField
              value={timeText}
              onChange={setTimeText}
              onFocus={() => setTimeFocused(true)}
              onBlur={() => setTimeFocused(false)}
            />
            {timeMode ? null : showMeals ? (
              <MealPicker value={meal} onChange={setPickedMeal} />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Goes in ${mealLabel}. Change the meal`}
                onPress={() => setShowMeals(true)}
                hitSlop={6}>
                <T variant="footnote">
                  Goes in {mealLabel}
                  {!pickedMeal && byTime ? ' (by time)' : ''} · <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>Change</T>
                </T>
              </Pressable>
            )}
            {replaceIds.length ? (
              <T variant="footnote">
                {meal === params.meal
                  ? `Adding this takes the ${replaceIds.length === 1 ? 'planned food' : `${replaceIds.length} planned foods`} off ${mealLabel}: you ate this instead.`
                  : 'Logged under a different meal, so your plan stays as it is.'}
              </T>
            ) : null}
            <Segmented
              value={combine}
              onChange={setCombine}
              options={[
                { label: 'Separate items', value: 'items' },
                { label: 'As one meal', value: 'one' },
              ]}
            />
          </>
        ) : null}
      </ScrollView>
      {footer && !typing ? <SheetFooter>{footer}</SheetFooter> : null}
    </View>
  );
}

/** The meal's photos in a row, each with a × to take it out (while you can still change them). */
function PhotoStrip({ photos, onRemove }: { photos: string[]; onRemove?: (i: number) => void }) {
  const c = useTheme();
  return (
    <View style={{ gap: Spacing.xs }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.sm, paddingTop: 6, paddingRight: 6 }}>
        {photos.map((uri, i) => (
          <View key={`${uri}-${i}`}>
            <Image source={{ uri }} style={{ width: 64, height: 64, borderRadius: Radius.md }} contentFit="cover" />
            {onRemove ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove photo ${i + 1}`}
                hitSlop={8}
                onPress={() => onRemove(i)}
                style={{
                  position: 'absolute',
                  top: -6,
                  right: -6,
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  backgroundColor: c.text,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <Icon name="close" size={12} color={c.bg} strokeWidth={3} />
              </Pressable>
            ) : null}
          </View>
        ))}
      </ScrollView>
      <T variant="footnote">
        {photos.length === 1
          ? `Add more photos of this meal if it helps (up to ${MAX_SCAN_PHOTOS}): another angle, a side, the label.`
          : `${photos.length} photos, read together as one meal.`}
      </T>
    </View>
  );
}

function PhotoView({ uri, analysing }: { uri: string; analysing: boolean }) {
  const c = useTheme();
  const reduceMotion = useReducedMotion();
  const sweep = useSharedValue(0);
  const [h, setH] = useState(0);
  useEffect(() => {
    if (!analysing || reduceMotion || h === 0) return;
    sweep.set(0);
    sweep.set(withRepeat(withTiming(h, { duration: 1200, easing: Easing.linear }), -1, false));
  }, [analysing, reduceMotion, h, sweep]);
  const band = useAnimatedStyle(() => ({ transform: [{ translateY: sweep.get() - 44 }] }));

  return (
    <View
      onLayout={(e) => setH(e.nativeEvent.layout.height)}
      style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 20, overflow: 'hidden', backgroundColor: c.raised }}>
      <Image source={{ uri }} style={{ width: '100%', height: '100%', opacity: analysing ? 0.45 : 1 }} contentFit="cover" />
      {analysing && !reduceMotion ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: 46 }, band]}>
          <View style={{ height: 44, backgroundColor: c.accentBg }} />
          <View style={{ height: 2, backgroundColor: c.accentLine }} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const STEPS: { key: Stage; label: string }[] = [
  { key: 'preparing', label: 'Preparing the photo' },
  { key: 'sending', label: 'Sending it to the AI' },
  { key: 'estimating', label: 'Identifying foods and portions' },
];

function Steps({ stage }: { stage: Stage }) {
  const c = useTheme();
  const current = STEPS.findIndex((s) => s.key === stage);
  return (
    <Card>
      <View accessibilityLiveRegion="polite" style={{ gap: Spacing.md }}>
      {STEPS.map((s, i) => (
        <Animated.View key={s.key} entering={motion(FadeIn.duration(220))} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.md }}>
          <View style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>
            {i < current ? (
              <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.goodBg, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="check" size={14} color={c.accentText} strokeWidth={2.6} />
              </View>
            ) : i === current ? (
              <ActivityIndicator size="small" color={c.accentLine} />
            ) : (
              <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: c.text3 }} />
            )}
          </View>
          <T color={i > current ? c.text3 : c.text} style={{ fontWeight: i === current ? '600' : '400' }}>
            {s.label}
          </T>
        </Animated.View>
      ))}
      </View>
    </Card>
  );
}

function Bubble({ text, mine }: { text: string; mine?: boolean }) {
  const c = useTheme();
  return (
    <View
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: 280,
        paddingHorizontal: 14,
        paddingVertical: 9,
        backgroundColor: mine ? c.raised : c.accentBg,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        borderBottomLeftRadius: mine ? 18 : 6,
        borderBottomRightRadius: mine ? 6 : 18,
      }}>
      <T style={{ fontSize: 14, lineHeight: 19 }}>{text}</T>
    </View>
  );
}

function ScanItemRow({
  item,
  first,
  portion,
  editing,
  onToggleEdit,
  onChange,
}: {
  item: EditableItem;
  first: boolean;
  portion: number;
  editing: boolean;
  onToggleEdit: () => void;
  onChange: (patch: Partial<EditableItem>) => void;
}) {
  const c = useTheme();
  return (
    <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: c.line }}>
      <Row gap={Spacing.md} style={{ minHeight: 60, opacity: item.include ? 1 : 0.45 }}>
        <ConfidenceDot level={item.confidence} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${item.name}, ${item.confidence} confidence. Edit`}
          onPress={onToggleEdit}
          disabled={!item.include}
          style={{ flex: 1, gap: 2, paddingVertical: 10 }}>
          <T numberOfLines={1}>{item.name}</T>
          <T variant="footnote" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
            {item.portion} · P {fmt(n(item.protein) * portion)} · C {fmt(n(item.carbs) * portion)} · F {fmt(n(item.fat) * portion)}
          </T>
        </Pressable>
        <Num size="xs">{fmt(n(item.kcal) * portion)}</Num>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={item.include ? `Remove ${item.name}` : `Put back ${item.name}`}
          onPress={() => onChange({ include: !item.include })}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          {item.include ? (
            <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.alert, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 10, height: 2, borderRadius: 1, backgroundColor: c.alert }} />
            </View>
          ) : (
            <T color={c.accentText} style={{ fontSize: 13, fontWeight: '700' }}>
              Undo
            </T>
          )}
        </PressableScale>
      </Row>
      {editing && item.include ? (
        <View style={{ gap: Spacing.sm, paddingBottom: Spacing.md }}>
          <Field label="Item" value={item.name} onChangeText={(v) => onChange({ name: v })} />
          <Field label="Portion" value={item.portion} onChangeText={(v) => onChange({ portion: v })} />
          <Row gap={Spacing.sm}>
            <Field style={{ flex: 1.2 }} label="kcal" value={item.kcal} onChangeText={(v) => onChange({ kcal: v })} keyboardType="decimal-pad" />
            <Field style={{ flex: 1 }} label="P g" value={item.protein} onChangeText={(v) => onChange({ protein: v })} keyboardType="decimal-pad" />
            <Field style={{ flex: 1 }} label="C g" value={item.carbs} onChangeText={(v) => onChange({ carbs: v })} keyboardType="decimal-pad" />
            <Field style={{ flex: 1 }} label="F g" value={item.fat} onChangeText={(v) => onChange({ fat: v })} keyboardType="decimal-pad" />
          </Row>
          <T variant="footnote">Amounts are for the whole item; “How much did you eat?” scales them.</T>
        </View>
      ) : null}
    </View>
  );
}
