import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Chip, Field, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import { getDayReminderTime, scheduleDayReminder, setDayReminderTime } from '@/lib/day-reminder';
import { formatClockInput } from '@/lib/fasting';
import { markSetup } from '@/lib/setup';

const PRESETS = ['08:00', '09:30', '19:00', '20:30', '21:30'];
const valid = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** Your daily check-in reminder: when it goes off, or off. */
export default function MyReminderScreen() {
  const { data } = useAsync(getDayReminderTime, 'my-reminder');
  if (!data) return <Loading />;
  return <Form initial={data.time} />;
}

function Form({ initial }: { initial: string | null }) {
  const c = useTheme();
  const me = useAuth().session?.user.id ?? '';
  const [on, setOn] = useState(initial !== null);
  const [time, setTime] = useState(initial ?? '20:30');
  const [busy, setBusy] = useState(false);
  const evening = Number(time.slice(0, 2)) >= 12;

  async function save() {
    setBusy(true);
    await setDayReminderTime(on ? time : null);
    await markSetup(me, 'reminder');
    // Asks for notifications the first time; Today corrects it for a day already closed.
    await scheduleDayReminder(today(), false, on);
    router.back();
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.lg}>
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          A nudge to check in: add anything you missed, rate the day and close it. It only goes off while the day is
          still open.
        </T>
        <Row gap={Spacing.sm}>
          <Chip label="On" active={on} onPress={() => setOn(true)} />
          <Chip label="Off" active={!on} onPress={() => setOn(false)} />
        </Row>
        {on ? (
          <>
            <Overline>When</Overline>
            <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
              {PRESETS.map((t) => (
                <Chip key={t} label={t} active={time === t} onPress={() => setTime(t)} />
              ))}
            </Row>
            <Field
              style={{ width: 140 }}
              label="Or choose a time"
              value={time}
              onChangeText={(v) => setTime(formatClockInput(v))}
              placeholder="20:30"
              maxLength={5}
              keyboardType="number-pad"
              error={time && !valid(time) ? 'Use HH:MM, e.g. 20:30' : undefined}
            />
            {valid(time) ? (
              <T variant="footnote" style={{ paddingHorizontal: 4 }}>
                {evening
                  ? `🔔 ${time} each evening, while the day's still open.`
                  : `🔔 ${time} the next morning, if the day before is still open.`}
              </T>
            ) : null}
          </>
        ) : null}
      </Screen>
      <SheetFooter>
        <Button title="Save" size="L" onPress={save} loading={busy} disabled={on && !valid(time)} />
      </SheetFooter>
    </View>
  );
}
