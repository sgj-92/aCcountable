import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Switch, View } from 'react-native';

import { Icon } from '@/components/icon';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Field, fmt, Row, Screen, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useFastingWindow, useMealSlots, useProfile } from '@/hooks/use-profile';
import { useTheme } from '@/hooks/use-theme';
import { addFood, type Meal } from '@/lib/api';
import { isValidISODate, today } from '@/lib/dates';
import {
  amountChoices,
  amountOf,
  labelMismatch,
  MAX_LABEL_PHOTOS,
  prepareLabelPhoto,
  readLabel,
  servingUnit,
  type LabelReading,
} from '@/lib/label';
import { slotForMinutes, SLOT_KEYS } from '@/lib/meals';
import { savePantryItems } from '@/lib/pantry';

const num = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return s.trim() === '' ? NaN : n;
};
const str = (n: number) => (n ? String(Math.round(n * 10) / 10) : '0');
const isMeal = (m: unknown): m is Meal => typeof m === 'string' && (SLOT_KEYS as readonly string[]).includes(m);

/**
 * Scan a nutrition label: photograph the panel (and the front, for the name), the AI reads it,
 * you check the numbers and how much you had, and it's logged and kept in your Pantry. With
 * `barcode` (a scan that found nothing), the Pantry food is filed under it so the next scan finds
 * it. With `pantry=1` (opened from the Pantry), it's only saved there.
 */
export default function ScanLabel() {
  const c = useTheme();
  const params = useLocalSearchParams<{ date?: string; meal?: string; time?: string; barcode?: string; pantry?: string; group?: string; groupName?: string }>();
  const forPantry = params.pantry === '1';
  const barcode = params.barcode && /^\d{6,14}$/.test(params.barcode) ? params.barcode : null;
  const date = params.date && isValidISODate(params.date) ? params.date : today();

  const [photos, setPhotos] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState<LabelReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The form, filled from the reading.
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [servingLabel, setServingLabel] = useState('');
  const [servingSize, setServingSize] = useState('');
  const [grams, setGrams] = useState('');
  const [keep, setKeep] = useState(true);

  // Which meal it goes in, as Add food works it out.
  const slots = useMealSlots();
  const { profile } = useProfile();
  const fastingWindow = useFastingWindow();
  const timeMode = profile?.meal_mode === 'time';
  const t = Number(params.time);
  const eatenAt = params.time && Number.isFinite(t) ? t : null;
  const meal: Meal = timeMode
    ? slotForMinutes(slots, eatenAt ?? new Date().getHours() * 60 + new Date().getMinutes(), fastingWindow)
    : isMeal(params.meal)
      ? params.meal
      : 'snack';
  const mealLabel = slots.find((s) => s.key === meal)?.label ?? 'your log';

  async function pick(source: 'camera' | 'library') {
    setError(null);
    const room = MAX_LABEL_PHOTOS - photos.length;
    if (room <= 0) return;
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', quality: 0.9 };
    if (source === 'library' && room > 1) Object.assign(options, { allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true });
    let res: ImagePicker.ImagePickerResult;
    if (source === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera access needed', 'Enable camera access in Settings to scan labels.');
        return;
      }
      res = await ImagePicker.launchCameraAsync(options);
    } else {
      res = await ImagePicker.launchImageLibraryAsync(options);
    }
    if (!res.canceled && res.assets.length) setPhotos([...photos, ...res.assets.map((a) => a.uri)].slice(0, MAX_LABEL_PHOTOS));
  }

  async function readIt() {
    if (!photos.length) return;
    setReading(true);
    setError(null);
    try {
      const r = await readLabel(await Promise.all(photos.map(prepareLabelPhoto)));
      if (!r.is_label) {
        setError('Couldn’t find a nutrition panel in that. Try a closer, sharper photo of the table on the back of the pack.');
        return;
      }
      setRead(r);
      setName(r.name);
      setBrand(r.brand);
      setKcal(str(r.kcal_100));
      setProtein(str(r.protein_100));
      setCarbs(str(r.carbs_100));
      setFat(str(r.fat_100));
      setServingLabel(r.serving_label);
      setServingSize(r.serving_size ? str(r.serving_size) : '');
      setGrams(str(r.serving_size || 100));
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  }

  // ── the reading as it stands ──
  const per = { kcal: num(kcal), protein: num(protein), carbs: num(carbs), fat: num(fat) };
  const g = num(grams);
  const servingG = num(servingSize);
  const unit = read?.per ?? 'g';
  const invalid = !name.trim()
    ? 'Give it a name'
    : Object.values(per).some((v) => !Number.isFinite(v) || v < 0) || per.kcal > 1000 || [per.protein, per.carbs, per.fat].some((v) => v > 100)
      ? 'Check the per 100 values'
      : !Number.isFinite(g) || g <= 0 || g > 10000
        ? `Enter how much you had, in ${unit}`
        : null;
  const totals = invalid ? null : amountOf(per, g);
  const mismatch = !invalid && labelMismatch(per);
  const choices = read
    ? amountChoices({ serving_label: servingLabel, serving_size: Number.isFinite(servingG) ? servingG : 0, pack_size: read.pack_size, per: unit })
    : [];
  const fullName = (brand.trim() ? `${name.trim()} · ${brand.trim()}` : name.trim()).slice(0, 200);

  async function save() {
    if (invalid || !totals) return;
    setBusy(true);
    setError(null);
    try {
      const u = servingUnit(servingLabel, Number.isFinite(servingG) ? servingG : 0);
      if (keep || forPantry) {
        await savePantryItems([
          {
            name: fullName,
            kcal_100g: Math.round(per.kcal * 10) / 10,
            protein_100g: Math.round(per.protein * 10) / 10,
            carbs_100g: Math.round(per.carbs * 10) / 10,
            fat_100g: Math.round(per.fat * 10) / 10,
            portion_g: Math.round(g * 10) / 10,
            unit_name: u?.name ?? null,
            unit_g: u?.grams ?? null,
            meals: [meal],
            source: 'manual',
            source_ref: barcode,
          },
        ]);
      }
      if (!forPantry) {
        const count = u && Math.abs(g / u.grams - Math.round(g / u.grams)) < 0.01 ? Math.round(g / u.grams) : null;
        await addFood([
          {
            date,
            meal,
            eaten_at: eatenAt,
            ...(params.group ? { group_id: params.group, group_name: params.groupName || 'Meal' } : {}),
            name: fullName,
            serving: count ? `${count} ${u!.name}${count === 1 ? '' : 's'} · ${fmt(g)} ${unit}` : `${fmt(g)} ${unit}`,
            ...totals,
            grams: Math.round(g * 10) / 10,
            source: 'manual',
            source_ref: null,
            ai_confidence: null,
          },
        ]);
      }
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (router.canGoBack()) router.back();
      else router.replace(forPantry ? '/pantry' : '/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  // ── step 1: the photos ──
  if (!read) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Screen padTop={false} padBottom={FOOTER_SPACE}>
          <Stack.Screen options={{ title: 'Scan a label' }} />
          {barcode ? (
            <Card style={{ gap: 4 }}>
              <T style={{ fontWeight: '600' }}>Not in the food databases yet</T>
              <T variant="footnote">
                Photograph its nutrition label instead. It’s saved to your Pantry under this barcode ({barcode}), so scanning it again finds it.
              </T>
            </Card>
          ) : null}
          <T variant="footnote">
            Photograph the nutrition table on the pack, flat and in focus. Add the front too if you want its name read. The values are read from the label, not
            estimated.
          </T>
          {photos.length ? (
            <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
              {photos.map((u, i) => (
                <View key={u}>
                  <Image source={{ uri: u }} style={{ width: 104, height: 104, borderRadius: Radius.md }} contentFit="cover" />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove photo ${i + 1}`}
                    onPress={() => setPhotos(photos.filter((x) => x !== u))}
                    hitSlop={8}
                    style={{ position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="close" size={14} color="#fff" strokeWidth={2.6} />
                  </Pressable>
                </View>
              ))}
            </Row>
          ) : null}
          {photos.length < MAX_LABEL_PHOTOS ? (
            <Row gap={Spacing.sm}>
              <Button title={photos.length ? 'Add a photo' : 'Take a photo'} icon="📷" variant={photos.length ? 'secondary' : 'primary'} onPress={() => pick('camera')} style={{ flex: 1 }} />
              <Button title="Choose" variant="secondary" onPress={() => pick('library')} style={{ flex: 1 }} />
            </Row>
          ) : null}
          {reading ? (
            <Row gap={Spacing.sm} style={{ justifyContent: 'center', paddingVertical: Spacing.md }}>
              <ActivityIndicator color={c.accentText} />
              <T variant="footnote">Reading the label…</T>
            </Row>
          ) : null}
          <ErrorText message={error} />
        </Screen>
        <SheetFooter>
          <Button title="Read the label" size="L" onPress={readIt} disabled={!photos.length} loading={reading} />
        </SheetFooter>
      </View>
    );
  }

  // ── step 2: check it, and how much you had ──
  const numberField = (label: string, value: string, set: (v: string) => void) => (
    <Field label={label} value={value} onChangeText={set} keyboardType="decimal-pad" style={{ flex: 1 }} selectTextOnFocus />
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padTop={false} padBottom={FOOTER_SPACE}>
        <Stack.Screen options={{ title: 'Check the label' }} />
        <Field label="Name" value={name} onChangeText={setName} maxLength={160} />
        <Field label="Brand · Optional" value={brand} onChangeText={setBrand} maxLength={60} />

        <Card style={{ gap: Spacing.md }}>
          <Overline>{`Per 100 ${unit}`}</Overline>
          <Row gap={Spacing.sm}>
            {numberField('Calories', kcal, setKcal)}
            {numberField('Protein g', protein, setProtein)}
          </Row>
          <Row gap={Spacing.sm}>
            {numberField('Carbs g', carbs, setCarbs)}
            {numberField('Fat g', fat, setFat)}
          </Row>
          {read.derived ? <T variant="footnote">Some values were worked out from per-serving or kJ figures on the label.</T> : null}
          {mismatch ? (
            <T variant="footnote" color={c.warn}>
              The calories don’t add up from the protein, carbs and fat. Check a digit wasn’t misread.
            </T>
          ) : null}
          {read.notes ? <T variant="footnote">{read.notes}</T> : null}
          {unit === 'ml' ? <T variant="footnote">Amounts in ml are counted as grams.</T> : null}
        </Card>

        <Row gap={Spacing.sm}>
          <Field label="Serving on the label" value={servingLabel} onChangeText={setServingLabel} placeholder="e.g. 1 bar" maxLength={40} style={{ flex: 1.4 }} />
          <Field label={`Serving ${unit}`} value={servingSize} onChangeText={setServingSize} keyboardType="decimal-pad" style={{ flex: 1 }} selectTextOnFocus />
        </Row>

        <Overline>How much you had</Overline>
        <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
          {choices.map((o) => (
            <Chip key={o.label} label={o.label} active={g === o.grams} onPress={() => setGrams(str(o.grams))} />
          ))}
        </Row>
        <Field label={`Amount, ${unit}`} value={grams} onChangeText={setGrams} keyboardType="decimal-pad" selectTextOnFocus />
        {totals ? (
          <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
            {`${fmt(totals.kcal)} kcal · P ${fmt(totals.protein_g)} · C ${fmt(totals.carbs_g)} · F ${fmt(totals.fat_g)}`}
          </T>
        ) : null}

        {forPantry ? null : (
          <Row style={{ justifyContent: 'space-between', gap: Spacing.md }}>
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '600' }}>Save to Pantry</T>
              <T variant="footnote">{barcode ? 'Scanning this barcode again finds it.' : 'Find it by name next time.'}</T>
            </View>
            <Switch accessibilityLabel="Save to Pantry" value={keep} onValueChange={setKeep} />
          </Row>
        )}
        <Button title="Scan again" variant="ghost" size="S" onPress={() => { setRead(null); setPhotos([]); }} style={{ alignSelf: 'center' }} />
        <ErrorText message={error ?? (invalid && name ? invalid : null)} />
      </Screen>
      <SheetFooter>
        <Button
          title={forPantry ? 'Save to Pantry' : totals ? `Add ${fmt(totals.kcal)} kcal to ${mealLabel}` : 'Add'}
          size="L"
          onPress={save}
          disabled={!!invalid}
          loading={busy}
        />
      </SheetFooter>
    </View>
  );
}
