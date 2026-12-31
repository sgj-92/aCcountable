import { router, Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { JourneyView } from '@/components/journey-view';
import { Button, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, today } from '@/lib/dates';
import { loadClientJourney } from '@/lib/journey';
import { useNicknames } from '@/lib/nicknames';

/** A client's Journey, for their coach: read-only, from the date they share from. */
export default function ClientJourneyScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const nick = useNicknames();
  const name = nick(params.id) || params.name || 'Client';
  const day = today();
  const { data, error, refreshing, refresh } = useAsync(() => loadClientJourney(params.id, day, name), `client-journey:${params.id}:${day}`);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: name }} />
      <JourneyView
        data={data}
        error={error}
        refreshing={refreshing}
        refresh={refresh}
        overline={(days) => (days ? `${name} · day ${days.toLocaleString('en-GB')}` : name)}
        underHeader={
          <View style={{ gap: Spacing.sm }}>
            <Row gap={Spacing.sm}>
              <Button
                title="Checklist"
                icon="📋"
                variant="secondary"
                size="S"
                accessibilityLabel={`Expectations and checklist for ${name}`}
                onPress={() => router.push({ pathname: '/client-checklist', params: { id: params.id, name } })}
              />
              <Button
                title="Check-in reminder"
                icon="🔔"
                variant="secondary"
                size="S"
                onPress={() => router.push({ pathname: '/checkin-reminder', params: { id: params.id, name } })}
              />
            </Row>
            {data?.visibleFrom ? (
              <T variant="footnote" style={{ paddingHorizontal: 4 }}>
                {name} shares from {formatDay(data.visibleFrom)}, so their road starts there.
              </T>
            ) : null}
          </View>
        }
        dayActions={(day) => [
          // Once you and they are talking about the day, carry on the conversation; otherwise comment.
          day.messages.length
            ? {
                label: 'Reply',
                run: () =>
                  router.push({
                    pathname: '/messages',
                    params: { other: params.id, name, ctx: JSON.stringify({ type: 'day', date: day.date, label: formatDay(day.date) }), about: params.id },
                  }),
              }
            : { label: 'Comment', run: () => router.push({ pathname: '/review-day', params: { id: params.id, name, date: day.date } }) },
          { label: 'Open day', run: () => router.push({ pathname: '/client', params: { id: params.id, name, date: day.date } }) },
        ]}
        footer={(plan) => (plan ? `The end of ${name}’s plan.` : `${name} has no training plan ahead yet.`)}
      />
    </View>
  );
}
