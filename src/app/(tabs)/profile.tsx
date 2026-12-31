import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, Switch, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppVersion } from '@/components/app-version';
import { CollapsibleSection, SubSection } from '@/components/collapsible-section';
import { Icon, type IconName } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Overline } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Field, fmt, Loading, Num, Row, Screen, Segmented, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useCountUp } from '@/hooks/use-count-up';
import { AccountsCard } from '@/components/account-switcher';
import { PeopleCard } from '@/components/coach-card';
import { HealthRow } from '@/components/health-row';
import { noteSimpleMode, setSimpleMode, useSimpleMode } from '@/lib/simple-mode';
import { setWidgetMode, useWidgetMode } from '@/lib/widget-pref';
import { healthName } from '@/lib/health-sync';
import { setWhoopEnabled, useWhoopEnabled } from '@/lib/whoop-pref';
import { useProfile } from '@/hooks/use-profile';
import { useTheme, useThemeMode } from '@/hooks/use-theme';
import { getProfile, updateProfile, type Profile } from '@/lib/api';
import { ledgerSyncStatus } from '@/lib/ledger-push';
import { ageOn, dmyToIso, formatDmyInput, isoToDmy, today } from '@/lib/dates';
import { FASTING_PRESETS, formatClock, formatClockInput, parseClock } from '@/lib/fasting';
import { addSlot, CLASSIC_SLOTS, MAX_MEALS, numberedSlots, resolveSlots, type MealSlot } from '@/lib/meals';
import { LIFESTYLE_LABELS, type Goal, type Lifestyle, type Sex } from '@/lib/nutrition';
import { signOut as endSession } from '@/lib/push';
import { targetFor } from '@/lib/targets';
import { motion } from '@/lib/motion';

type Form = {
  display_name: string;
  sex: Sex | null;
  /** DD-MM-YYYY as typed; stored as ISO. */
  birth_date: string;
  height_cm: string;
  weight_kg: string;
  lifestyle: Lifestyle;
  goal: Goal;
  goal_rate_kg_per_week: number;
  protein_g_per_kg: string;
  fat_pct: string;
  macro_mode: 'fuel' | 'split';
  split_protein_pct: string;
  split_carbs_pct: string;
  split_fat_pct: string;
  training_eat_back_pct: string;
  meal_slots: MealSlot[];
  meal_mode: 'meals' | 'time';
  week_balancing: boolean;
  fasting: boolean;
  /** "HH:MM" as typed */
  window_start: string;
  window_hours: string;
};

const toForm = (p: Profile): Form => ({
  display_name: p.display_name ?? '',
  sex: p.sex,
  birth_date: isoToDmy(p.birth_date),
  height_cm: p.height_cm?.toString() ?? '',
  weight_kg: p.weight_kg?.toString() ?? '',
  lifestyle: p.lifestyle,
  goal: p.goal,
  goal_rate_kg_per_week: p.goal_rate_kg_per_week,
  protein_g_per_kg: p.protein_g_per_kg.toString(),
  fat_pct: p.fat_pct.toString(),
  macro_mode: p.macro_mode,
  split_protein_pct: String(p.split_protein_pct),
  split_carbs_pct: String(p.split_carbs_pct),
  split_fat_pct: String(p.split_fat_pct),
  training_eat_back_pct: p.training_eat_back_pct.toString(),
  meal_slots: resolveSlots(p.meal_slots),
  meal_mode: p.meal_mode,
  week_balancing: p.week_balancing,
  fasting: !!p.eating_window_start && !!p.eating_window_end,
  window_start: p.eating_window_start ?? '12:00',
  window_hours: String(windowHours(p.eating_window_start, p.eating_window_end) ?? 8),
});

function windowHours(start: string | null, end: string | null): number | null {
  const s = parseClock(start);
  const e = parseClock(end);
  if (s == null || e == null) return null;
  return Math.round((((e - s + 1440) % 1440 || 1440) / 60) * 10) / 10;
}

/** End of the eating window ("HH:MM"), or null if the inputs aren't valid. */
function windowEnd(f: Pick<Form, 'window_start' | 'window_hours'>): string | null {
  const s = parseClock(f.window_start);
  const h = parseNum(f.window_hours);
  if (s == null || h == null || h <= 0 || h >= 24) return null;
  return formatClock(s + h * 60);
}

const parseNum = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return s.trim() === '' || Number.isNaN(n) ? null : n;
};

function validate(f: Form): string | null {
  if (f.birth_date && !dmyToIso(f.birth_date)) return 'Enter your birth date as DD-MM-YYYY';
  const h = parseNum(f.height_cm);
  if (h != null && (h < 100 || h > 250)) return 'Height must be 100–250 cm';
  const w = parseNum(f.weight_kg);
  if (w != null && (w < 30 || w > 300)) return 'Weight must be 30–300 kg';
  const p = parseNum(f.protein_g_per_kg);
  if (p == null || p < 0.5 || p > 4) return 'Protein must be 0.5–4 g/kg';
  const fat = parseNum(f.fat_pct);
  if (fat == null || fat < 10 || fat > 60) return 'Fat must be 10–60%';
  if (f.macro_mode === 'split') {
    const [sp, sc, sf] = [f.split_protein_pct, f.split_carbs_pct, f.split_fat_pct].map(parseNum);
    if (sp == null || sp < 10 || sp > 60) return 'Protein must be 10–60% of calories';
    if (sc == null || sc < 5 || sc > 70) return 'Carbs must be 5–70% of calories';
    if (sf == null || sf < 10 || sf > 60) return 'Fat must be 10–60% of calories';
    if (Math.round(sp + sc + sf) !== 100) return `Protein, carbs and fat must add up to 100% (now ${Math.round(sp + sc + sf)}%)`;
  }
  const e = parseNum(f.training_eat_back_pct);
  if (e == null || e < 0 || e > 150) return 'Eat-back must be 0–150%';
  if (f.meal_slots.some((s) => !s.label.trim())) return 'Give every meal a name';
  if (f.fasting) {
    if (parseClock(f.window_start) == null) return 'Enter when your eating window starts, e.g. 12:00';
    if (!windowEnd(f)) return 'Eating window must be between 1 and 23 hours';
  }
  return null;
}

const splitTotal = (f: Form) => Math.round([f.split_protein_pct, f.split_carbs_pct, f.split_fat_pct].reduce((t, v) => t + (parseNum(v) ?? 0), 0));

// One-line summaries for the closed sections.
function aboutSummary(f: Form): string {
  const iso = f.birth_date ? dmyToIso(f.birth_date) : null;
  return [
    f.display_name.trim(),
    iso ? `${ageOn(iso, today())} y` : '',
    f.height_cm ? `${f.height_cm} cm` : '',
    f.weight_kg ? `${f.weight_kg} kg` : '',
    LIFESTYLE_LABELS[f.lifestyle].title,
  ]
    .filter(Boolean)
    .join(' · ');
}

function goalSummary(f: Form): string {
  const goal = f.goal === 'maintain' ? 'Maintain' : `${f.goal === 'lose' ? 'Lose' : 'Gain'} ${f.goal_rate_kg_per_week} kg/wk`;
  const macros = f.macro_mode === 'split' ? `${f.split_protein_pct}/${f.split_carbs_pct}/${f.split_fat_pct} split` : `${f.protein_g_per_kg} g/kg protein`;
  return `${goal} · ${macros} · ${f.week_balancing ? 'balance week' : 'move on'}`;
}

function foodSummary(f: Form): string {
  const meals = f.meal_mode === 'time' ? 'By time' : `${f.meal_slots.length} meal${f.meal_slots.length === 1 ? '' : 's'}`;
  const hours = parseNum(f.window_hours);
  const fasting = f.fasting && hours && hours > 0 && hours < 24 ? `${fmt(24 - hours)}:${fmt(hours)} fasting` : 'no fasting';
  return `${meals} · ${fasting} · pantry`;
}

function devicesSummary(whoop: boolean, ledgerOn: boolean | null | undefined): string {
  return [healthName, whoop ? 'WHOOP' : '', ledgerOn ? 'Ledger' : ''].filter(Boolean).join(' · ') || 'Workouts and burn rates';
}

function toPatch(f: Form): Partial<Omit<Profile, 'id'>> {
  return {
    display_name: f.display_name.trim() || null,
    sex: f.sex,
    birth_date: f.birth_date ? dmyToIso(f.birth_date) : null,
    height_cm: parseNum(f.height_cm),
    weight_kg: parseNum(f.weight_kg),
    lifestyle: f.lifestyle,
    goal: f.goal,
    goal_rate_kg_per_week: f.goal_rate_kg_per_week,
    protein_g_per_kg: parseNum(f.protein_g_per_kg) ?? 1.8,
    fat_pct: parseNum(f.fat_pct) ?? 25,
    macro_mode: f.macro_mode,
    split_protein_pct: Math.round(parseNum(f.split_protein_pct) ?? 30),
    split_carbs_pct: Math.round(parseNum(f.split_carbs_pct) ?? 40),
    split_fat_pct: Math.round(parseNum(f.split_fat_pct) ?? 30),
    training_eat_back_pct: Math.round(parseNum(f.training_eat_back_pct) ?? 100),
    meal_slots: f.meal_slots.map((s) => ({ key: s.key, label: s.label.trim().slice(0, 30) })),
    meal_mode: f.meal_mode,
    week_balancing: f.week_balancing,
    eating_window_start: f.fasting ? formatClock(parseClock(f.window_start) ?? 720) : null,
    eating_window_end: f.fasting ? windowEnd(f) : null,
  };
}

export default function ProfileScreen() {
  const c = useTheme();
  const whoop = useWhoopEnabled();
  const { mode, setMode } = useThemeMode();
  const widgetMode = useWidgetMode();
  const { reload: reloadSharedProfile } = useProfile();
  const { data: profile, error: loadError } = useAsync(getProfile, 'profile');
  // The simple version: the phone's copy (kept in step with the profile), shown at once when switched.
  const simpleStored = useSimpleMode();
  const [simplePending, setSimplePending] = useState<boolean | null>(null);
  const simpleOn = simplePending ?? simpleStored;
  const profileId = profile?.id ?? '';
  useEffect(() => {
    if (profile) noteSimpleMode(profile.id, profile.simple_mode);
  }, [profile]);
  const setSimpleOn = (on: boolean) => setSimplePending(on);
  // null = untouched, so the form shows the loaded profile until the first edit.
  const [edited, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const { data: ledgerOn } = useAsync(ledgerSyncStatus, 'ledger-status');
  const insets = useSafeAreaInsets();
  const form = edited ?? (profile ? toForm(profile) : null);

  if (!profile || !form) {
    return <Screen>{loadError ? <ErrorText message={loadError} /> : <Loading />}</Screen>;
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const validation = validate(form);
  const preview = targetFor({ ...profile, ...toPatch(form) } as Profile, today(), []);

  const dirty = edited != null && JSON.stringify(edited) !== JSON.stringify(toForm(profile));

  async function save() {
    if (!profile || !form || validation) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateProfile(profile.id, toPatch(form));
      setForm(toForm(updated));
      await reloadSharedProfile();
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setSavedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const applyPreset = (slots: MealSlot[], name: string) =>
    Alert.alert(`Use ${name}?`, 'This renames all your meals. Anything logged keeps its place.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Rename', onPress: () => set('meal_slots', slots) },
    ]);

  const signOut = () =>
    Alert.alert('Sign out?', 'Your data stays in your account.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => endSession() },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padBottom={dirty ? 200 : undefined}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end', paddingBottom: 2 }}>
          <T variant="largeTitle">Profile</T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={dirty ? 'Save changes' : 'Saved'}
            accessibilityState={{ disabled: !dirty || !!validation }}
            disabled={!dirty || !!validation || saving}
            onPress={save}
            hitSlop={10}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 8 }}>
            {dirty ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accentText }} /> : null}
            <T style={{ fontSize: 17, fontWeight: '600' }} color={dirty && !validation ? c.accentText : c.text3}>
              {saving ? 'Saving…' : dirty ? 'Save' : savedAt ? 'Saved' : 'Save'}
            </T>
          </Pressable>
        </Row>

        {preview ? (
          <Card hero style={{ paddingVertical: 18, paddingHorizontal: Spacing.xl, gap: 4 }}>
            <Overline>Rest-day target</Overline>
            <Row gap={6} style={{ alignItems: 'baseline', paddingHorizontal: 4 }}>
              <PreviewKcal kcal={preview.kcal} />
              <T style={{ fontSize: 17, fontWeight: '600' }} color={c.text2}>
                kcal
              </T>
            </Row>
            <T variant="footnote" style={{ fontVariant: ['tabular-nums'], paddingHorizontal: 4 }}>
              P {preview.proteinG} g · C {preview.carbsG} g · F {preview.fatG} g · BMR {fmt(preview.bmr)}
            </T>
            <T variant="footnote" style={{ paddingHorizontal: 4 }}>
              Training days add the estimated burn of each session on top, mostly as carbs.
            </T>
            {profile.maintenance_adjust_kcal ? (
              <T variant="footnote" color={c.text} style={{ paddingHorizontal: 4 }}>
                Includes a {profile.maintenance_adjust_kcal > 0 ? '+' : '−'}
                {fmt(Math.abs(profile.maintenance_adjust_kcal))} kcal correction from your weigh-ins (change it on Journey → This week).
              </T>
            ) : null}
          </Card>
        ) : null}

        <CollapsibleSection id="profile-about" title="About you" icon="person" summary={aboutSummary(form)}>
          <SubSection first>
            <Field label="Name · optional" value={form.display_name} onChangeText={(v) => set('display_name', v)} />
            <View style={{ gap: 6 }}>
              <T variant="footnote">Sex (for the BMR formula)</T>
              <Segmented
                value={form.sex ?? ('' as Sex)}
                onChange={(v) => set('sex', v)}
                options={[
                  { label: 'Male', value: 'male' },
                  { label: 'Female', value: 'female' },
                ]}
              />
            </View>
            <Field
              label="Birth date"
              placeholder="DD-MM-YYYY"
              value={form.birth_date}
              onChangeText={(v) => set('birth_date', formatDmyInput(v))}
              keyboardType="number-pad"
              maxLength={10}
            />
            <Row gap={Spacing.md} style={{ alignItems: 'flex-start' }}>
              <Field style={{ flex: 1 }} label="Height cm" value={form.height_cm} onChangeText={(v) => set('height_cm', v)} keyboardType="decimal-pad" />
              <Field style={{ flex: 1 }} label="Weight kg" value={form.weight_kg} onChangeText={(v) => set('weight_kg', v)} keyboardType="decimal-pad" />
            </Row>
          </SubSection>
          <SubSection title="Daily activity, excluding training">
          <View accessibilityRole="radiogroup" style={{ gap: 6 }}>
            {(Object.keys(LIFESTYLE_LABELS) as Lifestyle[]).map((l) => {
              const on = form.lifestyle === l;
              return (
                <PressableScale
                  key={l}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => set('lifestyle', l)}
                  style={({ pressed }) => ({
                    minHeight: 52,
                    borderRadius: Radius.md,
                    paddingVertical: 7,
                    paddingHorizontal: 14,
                    justifyContent: 'center',
                    backgroundColor: on ? c.accent : pressed ? c.pressed : c.raised,
                  })}>
                  <T style={{ fontWeight: '600' }} color={on ? c.onAccent : c.text}>
                    {LIFESTYLE_LABELS[l].title}
                  </T>
                  <T style={{ fontSize: 13, lineHeight: 17 }} color={on ? c.onAccent : c.text2}>
                    {LIFESTYLE_LABELS[l].detail}
                  </T>
                </PressableScale>
              );
            })}
          </View>
          </SubSection>
          <View style={{ gap: 0, borderTopWidth: 1, borderTopColor: c.line }}>
          <NavRow icon="scale" title="Weight & trend" meta="Weigh-ins and the smoothed trend" onPress={() => router.push('/weigh-in')} />
          </View>
        </CollapsibleSection>

        <CollapsibleSection id="profile-goal" title="Goal & targets" icon="flame" summary={goalSummary(form)}>
          <SubSection first title="Goal">
            <Segmented
              value={form.goal}
              onChange={(v) => set('goal', v)}
              options={[
                { label: 'Lose', value: 'lose' },
                { label: 'Maintain', value: 'maintain' },
                { label: 'Gain', value: 'gain' },
              ]}
            />
            {form.goal !== 'maintain' ? (
              <View style={{ gap: 6 }}>
                <T variant="footnote">Rate per week</T>
                <Row style={{ flexWrap: 'wrap' }}>
                  {[0.25, 0.5, 0.75, 1].map((r) => (
                    <Chip key={r} label={`${r} kg`} active={form.goal_rate_kg_per_week === r} onPress={() => set('goal_rate_kg_per_week', r)} />
                  ))}
                </Row>
              </View>
            ) : null}
          </SubSection>
          <SubSection title="Macros">
            <Segmented
              value={form.macro_mode}
              onChange={(v) => set('macro_mode', v)}
              options={[
                { label: 'Carbs fuel training', value: 'fuel' },
                { label: 'Fixed split', value: 'split' },
              ]}
            />
            {form.macro_mode === 'fuel' ? (
              <>
                <Row gap={Spacing.sm} style={{ alignItems: 'flex-start' }}>
                  <Field style={{ flex: 1 }} label="Protein g/kg" value={form.protein_g_per_kg} onChangeText={(v) => set('protein_g_per_kg', v)} keyboardType="decimal-pad" />
                  <Field style={{ flex: 1 }} label="Fat % of rest day" value={form.fat_pct} onChangeText={(v) => set('fat_pct', v)} keyboardType="decimal-pad" />
                </Row>
                <T variant="footnote">
                  Protein and fat stay the same every day; the extra calories on training days are all carbs. On a big training
                  day fat can look low as a share of the day.
                </T>
              </>
            ) : (
              <>
                <Row gap={Spacing.sm} style={{ alignItems: 'flex-start' }}>
                  <Field style={{ flex: 1 }} label="Protein %" value={form.split_protein_pct} onChangeText={(v) => set('split_protein_pct', v)} keyboardType="number-pad" />
                  <Field style={{ flex: 1 }} label="Carbs %" value={form.split_carbs_pct} onChangeText={(v) => set('split_carbs_pct', v)} keyboardType="number-pad" />
                  <Field style={{ flex: 1 }} label="Fat %" value={form.split_fat_pct} onChangeText={(v) => set('split_fat_pct', v)} keyboardType="number-pad" />
                </Row>
                <T variant="footnote">
                  {splitTotal(form) === 100
                    ? 'Shares of each day’s calories, so protein, carbs and fat all go up on training days.'
                    : `These add up to ${splitTotal(form)}%. Make them 100%.`}
                </T>
              </>
            )}
          </SubSection>
          <SubSection title="Fine-tuning">
            <Row gap={Spacing.sm} style={{ alignItems: 'flex-start' }}>
              <Field style={{ flex: 1 }} label="Eat-back %" value={form.training_eat_back_pct} onChangeText={(v) => set('training_eat_back_pct', v)} keyboardType="number-pad" />
              <View style={{ flex: 2 }} />
            </Row>
            <T variant="footnote">
              Eat-back is how much of each session’s estimated burn becomes fuel. A quarter of a big session’s fuel moves to the
              next day for recovery, each day’s carbs are capped by its training (anything over is shared across the rest of the
              week), and your weigh-ins correct the base once a week, so you’re fuelled and still losing at your goal rate.
            </T>
          </SubSection>
          <SubSection title="When you go over">
            <Segmented
              value={form.week_balancing ? 'balance' : 'neutral'}
              onChange={(v) => set('week_balancing', v === 'balance')}
              options={[
                { label: 'Move on', value: 'neutral' },
                { label: 'Balance the week', value: 'balance' },
              ]}
            />
            <T variant="footnote">
              {form.week_balancing
                ? 'A day over or under is spread across the rest of the week (at most 400 kcal a day less, never below your BMR), so the week lands on budget.'
                : 'Adherence-neutral: a day over or under is just recorded. No red, and tomorrow keeps its own target; there’s nothing to make up. Your weigh-ins adjust the base each week from what you actually ate, however close you were.'}
            </T>
          </SubSection>
          <View style={{ gap: 0, borderTopWidth: 1, borderTopColor: c.line }}>
            <NavRow icon="clock" title="Day types" meta="Agreed days: targets, training and meals (your Program is on the Plan tab)" onPress={() => router.push('/day-types')} />
          </View>
        </CollapsibleSection>

        <CollapsibleSection id="profile-food" title="Food & meals" icon="list" summary={foodSummary(form)}>
          <SubSection first title="Meals">
            <Segmented
              value={form.meal_mode}
              onChange={(v) => set('meal_mode', v)}
              options={[
                { label: 'Meals', value: 'meals' },
                { label: 'Just times', value: 'time' },
              ]}
            />
            {form.meal_mode === 'time' ? (
              <T variant="footnote">
                Today shows food by the time you ate it, with no meal names. Planned meals still use the list below (and so
                does Ledger).
              </T>
            ) : null}
            <Row style={{ flexWrap: 'wrap' }}>
              <Chip
                label="Breakfast · Lunch · Dinner"
                active={JSON.stringify(form.meal_slots) === JSON.stringify(CLASSIC_SLOTS)}
                onPress={() => applyPreset(CLASSIC_SLOTS, 'Breakfast, Lunch, Dinner')}
              />
              <Chip
                label="Meal 1 · 2 · 3…"
                active={form.meal_slots.every((sl, i) => sl.label === `Meal ${i + 1}`)}
                onPress={() => applyPreset(numberedSlots(form.meal_slots.length), 'numbered meals')}
              />
            </Row>
            {form.meal_slots.map((slot, i) => (
              <Animated.View key={slot.key} entering={motion(FadeIn.duration(180))} exiting={motion(FadeOut.duration(160))} layout={motion(LinearTransition)}>
                <Row gap={Spacing.sm}>
                  <TextInput
                    value={slot.label}
                    onChangeText={(v) => set('meal_slots', form.meal_slots.map((sl, j) => (j === i ? { ...sl, label: v } : sl)))}
                    maxLength={30}
                    placeholder={`Meal ${i + 1}`}
                    placeholderTextColor={c.text3}
                    selectionColor={c.accentLine}
                    accessibilityLabel={`Name of meal ${i + 1}`}
                    style={{ flex: 1, minWidth: 0, height: 44, backgroundColor: c.raised, color: c.text, borderRadius: 12, paddingHorizontal: 14, fontSize: 17 }}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${slot.label || `meal ${i + 1}`}`}
                    disabled={form.meal_slots.length <= 1}
                    onPress={() => set('meal_slots', form.meal_slots.filter((_, j) => j !== i))}
                    style={{ height: 44, justifyContent: 'center', paddingHorizontal: 4, opacity: form.meal_slots.length <= 1 ? 0.4 : 1 }}>
                    <T color={c.alert} style={{ fontWeight: '600' }}>
                      Remove
                    </T>
                  </Pressable>
                </Row>
              </Animated.View>
            ))}
            {form.meal_slots.length < MAX_MEALS ? (
              <Button title="+ Add meal" variant="ghost" onPress={() => set('meal_slots', addSlot(form.meal_slots))} style={{ alignSelf: 'flex-start' }} />
            ) : null}
            <T variant="footnote">Up to {MAX_MEALS} meals. Removing one doesn’t delete anything logged under it.</T>
          </SubSection>
          <SubSection title="Intermittent fasting">
            <Row style={{ justifyContent: 'space-between', minHeight: 44 }}>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '600' }}>Eating window</T>
                <T variant="footnote">Shows your window and fast on Today.</T>
              </View>
              <Switch
                value={form.fasting}
                onValueChange={(v) => set('fasting', v)}
                trackColor={{ true: c.switchOn, false: c.track }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Intermittent fasting"
              />
            </Row>
            {form.fasting ? (
              <Animated.View entering={motion(FadeIn.duration(220))} style={{ gap: Spacing.md }}>
                <Row style={{ flexWrap: 'wrap' }}>
                  {FASTING_PRESETS.map((pr) => (
                    <Chip key={pr.id} label={pr.label} active={parseNum(form.window_hours) === pr.windowHours} onPress={() => set('window_hours', String(pr.windowHours))} />
                  ))}
                </Row>
                <Row gap={Spacing.md} style={{ alignItems: 'flex-start' }}>
                  <Field
                    style={{ flex: 1 }}
                    label="Window opens"
                    placeholder="12:00"
                    value={form.window_start}
                    onChangeText={(v) => set('window_start', formatClockInput(v))}
                    keyboardType="number-pad"
                    maxLength={5}
                  />
                  <Field style={{ flex: 1 }} label="Length h" value={form.window_hours} onChangeText={(v) => set('window_hours', v)} keyboardType="decimal-pad" />
                </Row>
                {windowEnd(form) ? (
                  <T variant="footnote" color={c.text}>
                    Eat {formatClock(parseClock(form.window_start)!)}–{windowEnd(form)}, fast for {fmt(24 - (parseNum(form.window_hours) ?? 0))} h.
                  </T>
                ) : null}
              </Animated.View>
            ) : null}
          </SubSection>
          <View style={{ gap: 0, borderTopWidth: 1, borderTopColor: c.line }}>
          <NavRow icon="file" title="Pantry" meta="Your foods and usual portions" onPress={() => router.push('/pantry')} />
          </View>
        </CollapsibleSection>

        <CollapsibleSection id="profile-devices" title="Training & connected apps" icon="stopwatch" summary={devicesSummary(whoop, ledgerOn)}>
          <View style={{ gap: 0 }}>
            <Row gap={Spacing.md} style={{ minHeight: 56 }}>
              <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="stopwatch" size={18} color={c.text2} />
              </View>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '600' }}>WHOOP</T>
                <T variant="footnote">
                  {whoop
                    ? 'Shown: import your WHOOP export for your own burn rates'
                    : `Hidden${healthName ? `: ${healthName} workouts give your burn rates` : ''}`}
                </T>
              </View>
              <Switch
                value={whoop}
                onValueChange={setWhoopEnabled}
                trackColor={{ true: c.switchOn, false: c.track }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Show WHOOP"
              />
            </Row>
            {whoop ? (
              <NavRow icon="stopwatch" title="WHOOP history" meta="Your own burn rates per activity" onPress={() => router.push('/whoop-import')} divider />
            ) : null}
            <Row gap={Spacing.md} style={{ minHeight: 56, borderTopWidth: 1, borderTopColor: c.line }}>
              <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="check" size={16} color={ledgerOn ? c.good : c.text3} strokeWidth={2.4} />
              </View>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '600' }}>Ledger sync</T>
                <T variant="footnote">
                  {ledgerOn == null
                    ? 'Checking…'
                    : ledgerOn
                      ? 'On: training, meals, nutrition and weight sync with Ledger'
                      : 'Not set up yet'}
                </T>
              </View>
            </Row>
            <HealthRow profile={profile} />
          </View>
        </CollapsibleSection>

        <PeopleCard />

        <Card style={{ gap: Spacing.sm }}>
          <T style={{ fontWeight: '700' }}>Tasks from a coach</T>
          <T variant="footnote">Got a checklist from a coach in person? Add it to tick off on Today and see on your Journey.</T>
          <Button title="Add tasks a coach gave you" variant="secondary" size="S" icon="📋" style={{ alignSelf: 'flex-start' }} onPress={() => router.push('/my-checklist')} />
        </Card>

        <AccountsCard />

        <CollapsibleSection id="profile-app" title="App" icon="info" summary={`Appearance: ${mode[0].toUpperCase()}${mode.slice(1)}`}>
          <View style={{ gap: 6 }}>
            <T variant="footnote">Appearance</T>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { label: 'Dark', value: 'dark' },
                { label: 'Light', value: 'light' },
                { label: 'System', value: 'system' },
              ]}
            />
          </View>
          <Row style={{ justifyContent: 'space-between', gap: Spacing.md }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '600' }}>Simple version</T>
              <T variant="footnote">
                A daily check-in instead of the full diary: how eating went and what training you did, for the people you
                share with. No calories or macros.
              </T>
            </View>
            <Switch
              accessibilityLabel="Simple version"
              value={simpleOn}
              onValueChange={(on) => {
                setSimpleOn(on);
                setSimpleMode(profileId, on).then(
                  () => setSimplePending(null),
                  () => setSimplePending(null),
                );
              }}
            />
          </Row>
          {Platform.OS === 'web' ? null : (
            <View style={{ gap: 6 }}>
              <T variant="footnote">Home-screen widget</T>
              <Segmented
                value={widgetMode}
                onChange={setWidgetMode}
                options={[
                  { label: 'Macros', value: 'macros' },
                  { label: 'Today', value: 'today' },
                  { label: 'Checklist', value: 'checklist' },
                ]}
              />
              <T variant="footnote">
                {widgetMode === 'today'
                  ? 'Calories left, today’s training, water, and the day of your training plan.'
                  : widgetMode === 'checklist'
                    ? Platform.OS === 'ios'
                      ? 'Today’s checklist from your coaches. Tick items off right on the widget (iOS 17 or later); they’re saved when you next open aCcountable.'
                      : 'Today’s checklist from your coaches, with what’s done. Tick items off in the app.'
                    : 'Calories, protein, fat and carbs against your targets.'}{' '}
                Add it from the home screen: long-press, Edit, Add Widget, aCcountable.
              </T>
            </View>
          )}
          <AppVersion />
        </CollapsibleSection>

        <ErrorText message={dirty ? validation ?? error : error} />

        <Button title="Sign out" variant="ghost" onPress={signOut} style={{ alignSelf: 'center', marginTop: Spacing.xxl }} />
        <T variant="footnote" style={{ textAlign: 'center' }} color={c.text3}>
          Estimates only — not medical advice.
        </T>
      </Screen>
      {dirty ? (
        <View
          style={{
            position: 'absolute',
            left: Spacing.lg,
            right: Spacing.lg,
            bottom: insets.bottom + 62 + 12,
          }}>
          <Button title="Save changes" size="L" onPress={save} loading={saving} disabled={!!validation} style={{ boxShadow: c.e2 }} />
        </View>
      ) : null}
    </View>
  );
}

function PreviewKcal({ kcal }: { kcal: number }) {
  return (
    <Num size="hero" style={{ fontSize: 48, lineHeight: 52 }}>
      {fmt(useCountUp(kcal))}
    </Num>
  );
}

function NavRow({
  icon,
  title,
  meta,
  onPress,
  divider,
}: {
  icon: IconName;
  title: string;
  meta: string;
  onPress: () => void;
  divider?: boolean;
}) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        borderTopWidth: divider ? 1 : 0,
        borderTopColor: c.line,
        opacity: pressed ? 0.7 : 1,
      })}>
      <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={c.text2} />
      </View>
      <View style={{ flex: 1 }}>
        <T style={{ fontWeight: '600' }}>{title}</T>
        <T variant="footnote">{meta}</T>
      </View>
      <Icon name="chevron-right" size={16} color={c.text3} strokeWidth={2.2} />
    </Pressable>
  );
}
