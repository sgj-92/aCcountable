// Someone's simple-version check-in for a day, as the people they share with see it.
import { View } from 'react-native';

import { Card, Row, T } from '@/components/ui';
import { Overline } from '@/components/sheet';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { TrainingSession } from '@/lib/api';
import { EATING, hasContent, type DayCheckin } from '@/lib/checkins';
import { sessionLabel } from '@/lib/targets';

export function CheckinView({
  checkin,
  sessions,
  name,
  isToday,
  full,
}: {
  checkin: DayCheckin | null | undefined;
  sessions: TrainingSession[];
  name: string;
  isToday: boolean;
  /** Also lists training sessions and says when there's nothing (for someone on the simple version). */
  full?: boolean;
}) {
  const c = useTheme();
  const shown = hasContent(checkin) ? checkin! : null;
  if (!shown && !full) return null;
  const eatColors = shown?.eating
    ? shown.eating === 'on'
      ? { fg: c.good, bg: c.goodBg }
      : shown.eating === 'mostly'
        ? { fg: c.warn, bg: c.warnBg }
        : { fg: c.alert, bg: c.alertBg }
    : null;
  const time = shown?.updated_at ? new Date(shown.updated_at) : null;
  return (
    <Card style={{ gap: Spacing.md }}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <T variant="headline">Check-in</T>
        {time ? (
          <T variant="footnote" style={{ fontVariant: ['tabular-nums'] }}>
            {`${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`}
          </T>
        ) : null}
      </Row>
      {!shown && sessions.length === 0 ? (
        <T variant="footnote">{`${name} hasn’t checked in ${isToday ? 'yet today' : 'for this day'}.`}</T>
      ) : (
        <>
          <View style={{ gap: 6 }}>
            <Overline>Eating</Overline>
            {shown?.eating && eatColors ? (
              <View style={{ alignSelf: 'flex-start', backgroundColor: eatColors.bg, borderRadius: Radius.pill, paddingHorizontal: 12, paddingVertical: 4 }}>
                <T style={{ color: eatColors.fg, fontWeight: '700' }}>{EATING[shown.eating]}</T>
              </View>
            ) : null}
            {shown?.eating_note ? <T color={c.text}>{shown.eating_note}</T> : null}
            {!shown?.eating && !shown?.eating_note ? <T variant="footnote">Nothing said</T> : null}
          </View>
          <View style={{ gap: 6 }}>
            <Overline color={c.training}>Training</Overline>
            {full
              ? sessions.map((s) => (
                  <T key={s.id} style={{ fontWeight: '600' }}>
                    {sessionLabel(s)} · {s.missed ? 'didn’t happen' : `${s.actual_duration_min ?? s.duration_min}′`}
                  </T>
                ))
              : null}
            {shown?.rest ? <T style={{ fontWeight: '600' }}>Rest day</T> : null}
            {shown?.training_note ? <T color={c.text}>{shown.training_note}</T> : null}
            {!shown?.rest && !shown?.training_note && !(full && sessions.length) ? <T variant="footnote">Nothing said</T> : null}
          </View>
        </>
      )}
    </Card>
  );
}
