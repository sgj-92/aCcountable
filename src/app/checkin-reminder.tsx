import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Switch, View } from 'react-native';

import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Chip, ErrorText, Field, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { myClients } from '@/lib/coach';
import {
  DAY_LETTERS,
  DEFAULT_TIME,
  describeReminder,
  EVERY_DAY,
  normaliseDays,
  TIME_PRESETS,
  validTime,
  WEEKDAYS,
  type CoachReminder,
  type IsoWeekday,
} from '@/lib/coach-reminder-logic';
import { deleteCoachReminder, getCoachReminder, saveCoachReminder, syncCoachReminders } from '@/lib/coach-reminders';
import { formatClockInput } from '@/lib/fasting';

/** A reminder on your phone to check in with a client, at a time and on days you choose. */
export default function CheckinReminderScreen() {
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const name = params.name || 'your client';
  const { data, error } = useAsync(() => getCoachReminder(params.id), `coach-reminder:${params.id}`);
  if (data === undefined) {
    return <Screen padTop={false}>{error ? <ErrorText message={error} /> : <Loading />}</Screen>;
  }
  return <ReminderForm key={params.id} clientId={params.id} name={name} saved={data} />;
}

function ReminderForm({ clientId, name, saved }: { clientId: string; name: string; saved: CoachReminder | null }) {
  const c = useTheme();
  const { session } = useAuth();
  const [enabled, setEnabled] = useState(saved?.enabled ?? true);
  const [time, setTime] = useState(saved?.time ?? DEFAULT_TIME);
  const [days, setDays] = useState<IsoWeekday[]>(saved?.days ?? EVERY_DAY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const timeError = time && !validTime(time) ? 'Use HH:MM, e.g. 20:30' : null;
  const toggleDay = (d: IsoWeekday) => setDays((ds) => (ds.includes(d) ? ds.filter((x) => x !== d) : normaliseDays([...ds, d])));

  async function save() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await saveCoachReminder(session.user.id, clientId, time, days, enabled);
      const allowed = await syncCoachReminders(await myClients(true), enabled);
      if (enabled && Platform.OS !== 'web' && !allowed) {
        setWarning('Saved, but notifications are off for aCcountable on this phone. Turn them on in Settings to get the reminder.');
        setBusy(false);
        return;
      }
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteCoachReminder(clientId);
      await syncCoachReminders(await myClients(true));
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
          A notification on your phone to check in with {name}. Tap it to see their day, then leave a comment or a verdict.
        </T>
        <Row style={{ minHeight: 44, justifyContent: 'space-between', paddingHorizontal: 4 }}>
          <T style={{ fontWeight: '600', flex: 1 }}>Remind me</T>
          <Switch
            value={enabled}
            onValueChange={setEnabled}
            trackColor={{ true: c.switchOn, false: c.track }}
            thumbColor="#FFFFFF"
            accessibilityLabel="Remind me to check in"
          />
        </Row>

        <View style={{ gap: Spacing.sm, opacity: enabled ? 1 : 0.5 }} pointerEvents={enabled ? 'auto' : 'none'}>
          <Overline>Time</Overline>
          <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
            {TIME_PRESETS.map((t) => (
              <Chip key={t} label={t} active={time === t} onPress={() => setTime(t)} />
            ))}
          </Row>
          <Field
            style={{ width: 140 }}
            label="Or choose a time"
            value={time}
            onChangeText={(v) => setTime(formatClockInput(v))}
            placeholder="20:30"
            keyboardType="number-pad"
            maxLength={5}
            error={timeError}
          />

          <Overline>Days</Overline>
          <Row gap={6} style={{ flexWrap: 'wrap' }}>
            {DAY_LETTERS.map((l, i) => {
              const d = (i + 1) as IsoWeekday;
              return <Chip key={d} label={l} active={days.includes(d)} onPress={() => toggleDay(d)} />;
            })}
          </Row>
          <Row gap={Spacing.sm}>
            <Chip label="Every day" active={days.length === 7} onPress={() => setDays(EVERY_DAY)} />
            <Chip label="Weekdays" active={days.join() === WEEKDAYS.join()} onPress={() => setDays(WEEKDAYS)} />
          </Row>
          {days.length && validTime(time) ? (
            <T variant="footnote" color={c.text} style={{ paddingHorizontal: 4 }}>
              🔔 {describeReminder({ time, days })}
            </T>
          ) : null}
        </View>

        {Platform.OS === 'web' ? (
          <T variant="footnote" style={{ paddingHorizontal: 4 }}>
            Reminders arrive in the aCcountable app on your phone, not in the browser.
          </T>
        ) : null}
        {warning ? (
          <T variant="footnote" color={c.warn} style={{ paddingHorizontal: 4 }}>
            {warning}
          </T>
        ) : null}
        <ErrorText message={error} />
        {saved ? <Button title="Remove reminder" variant="ghost" onPress={remove} disabled={busy} style={{ alignSelf: 'center' }} /> : null}
      </Screen>
      <SheetFooter>
        <Button title="Save" size="L" onPress={save} loading={busy} disabled={!!timeError || !validTime(time) || !days.length} />
      </SheetFooter>
    </View>
  );
}
