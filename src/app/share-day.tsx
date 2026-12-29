import * as Sharing from 'expo-sharing';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Share, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { SHARE_CARD_WIDTH, ShareDayCard } from '@/components/share-day-card';
import { Button, ErrorText, Loading, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { computeWeek, loadWeek } from '@/lib/adaptive';
import { formatLongDay, isValidISODate, today } from '@/lib/dates';
import { resolveSlots } from '@/lib/meals';
import { getSteps } from '@/lib/groups';
import { shareDaySummary, shareDayText } from '@/lib/share-day';
import { getWater } from '@/lib/water';
import { sessionKcalDetail, sessionLabel } from '@/lib/targets';

/** Share a day as one picture: training, food, and calories and macros against the targets. */
export default function ShareDaySheet() {
  const c = useTheme();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && isValidISODate(params.date) ? params.date : today();
  const card = useRef<ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const { data, error } = useAsync(() => loadWeek(date), `share:${date}`);
  // Water and steps for the day (left off the picture if they can't be read).
  const { data: extras } = useAsync(
    async () => {
      const [ml, steps] = await Promise.all([getWater(date).catch(() => 0), getSteps(date).catch(() => null)]);
      return { ml, steps };
    },
    `share-extras:${date}`,
  );

  if (!data) return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;

  const view = computeWeek(data, today());
  const day = view?.days[date];
  if (!view || !day) {
    return (
      <Screen padTop={false}>
        <T variant="footnote">Finish your profile first, so the day has targets to show.</T>
      </Screen>
    );
  }
  const { profile } = data;
  const sessions = data.sessions.filter((s) => s.date === date);
  const food = data.food.filter((f) => f.date === date);
  const summary = shareDaySummary({
    food,
    sessions,
    slots: resolveSlots(profile.meal_slots),
    byTime: profile.meal_mode === 'time',
    target: { kcal: day.adjusted, protein: day.proteinG, carbs: day.carbsG, fat: day.fatG },
    sessionKcal: (s) => sessionKcalDetail(profile, s, view.rates)?.added ?? null,
    sessionName: sessionLabel,
  });
  const title =
    day.raw.dayType ?? (sessions.length ? `${sessions.map(sessionLabel).join(' + ')} day` : 'Rest day');
  const diary = view.diary.has(date);

  const text = shareDayText(summary, {
    dateLabel: formatLongDay(date),
    title,
    note: diary ? 'Diary only: not counted' : null,
    written: data.notes?.[date] ?? null,
    water: extras ? { ml: extras.ml, target: profile.water_target_ml } : null,
    steps: extras?.steps ?? null,
  });

  async function shareText() {
    setShareError(null);
    try {
      if (Platform.OS === 'web') {
        // Web: the browser's share sheet where there is one, otherwise copy it.
        if (typeof navigator.share === 'function') await navigator.share({ text });
        else {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        }
      } else {
        await Share.share({ message: text });
      }
    } catch (e) {
      // Closing the share sheet isn't an error.
      if (!(e instanceof Error && e.name === 'AbortError')) setShareError(e instanceof Error ? e.message : String(e));
    }
  }

  async function share() {
    setBusy(true);
    setShareError(null);
    try {
      if (Platform.OS === 'web') {
        // Web can't share a local file: save the picture instead.
        const uri = await captureRef(card, { format: 'png', result: 'data-uri' });
        const a = document.createElement('a');
        a.href = uri;
        a.download = `aCcountable-${date}.png`;
        a.click();
      } else {
        const uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' });
        if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
        await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share your day' });
      }
    } catch (e) {
      setShareError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: 'Share your day' }} />
      <View style={{ alignItems: 'center' }}>
        {/* Captured as the picture (a plain wrapper so it isn't flattened away on Android). */}
        <View ref={card} collapsable={false} style={{ width: SHARE_CARD_WIDTH + 24, padding: 12, backgroundColor: c.bg }}>
          <ShareDayCard
            summary={summary}
            dateLabel={formatLongDay(date)}
            title={title}
            note={diary ? 'Diary only: not counted' : null}
            written={data.notes?.[date] ?? null}
            water={extras ? { ml: extras.ml, target: profile.water_target_ml } : null}
            steps={extras?.steps ?? null}
          />
        </View>
      </View>
      <ErrorText message={shareError} />
      <Button
        title={Platform.OS === 'web' ? 'Save picture' : 'Share picture'}
        size="L"
        onPress={share}
        loading={busy}
        style={{ marginTop: Spacing.md }}
      />
      <Button
        title={copied ? 'Copied ✓' : 'Share as text'}
        variant="secondary"
        size="L"
        onPress={shareText}
      />
      <T variant="footnote" style={{ textAlign: 'center' }}>
        Send it in a message, post it, or save it to your photos. As text it pastes anywhere: totals, training and
        each meal on its own line.
      </T>
    </Screen>
  );
}
