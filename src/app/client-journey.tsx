import { router, Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { JourneyView } from '@/components/journey-view';
import { T } from '@/components/ui';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, today } from '@/lib/dates';
import { loadClientJourney } from '@/lib/journey';

/** A client's Journey, for their coach: read-only, from the date they share from. */
export default function ClientJourneyScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const name = params.name || 'Client';
  const day = today();
  const { data, error, refreshing, refresh } = useAsync(() => loadClientJourney(params.id, day), `client-journey:${params.id}:${day}`);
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
          data?.visibleFrom ? (
            <T variant="footnote" style={{ paddingHorizontal: 4 }}>
              {name} shares from {formatDay(data.visibleFrom)}, so their road starts there.
            </T>
          ) : null
        }
        dayActions={[
          { label: 'Comment', run: (date) => router.push({ pathname: '/review-day', params: { id: params.id, name, date } }) },
          { label: 'Open day', run: (date) => router.push({ pathname: '/client', params: { id: params.id, name, date } }) },
        ]}
        footer={(plan) => (plan ? `The end of ${name}’s plan.` : `${name} has no training plan ahead yet.`)}
      />
    </View>
  );
}
