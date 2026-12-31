import { Stack, useLocalSearchParams } from 'expo-router';

import { ReviewDayCard } from '@/components/day-review';
import { Screen } from '@/components/ui';
import { formatDay, isValidISODate, today } from '@/lib/dates';

/** A coach's comment (and verdict, if they like) on one of a client's days, opened from their Journey. */
export default function ReviewDayScreen() {
  const params = useLocalSearchParams<{ id: string; name?: string; date?: string }>();
  const name = params.name || 'Client';
  const date = params.date && isValidISODate(params.date) ? params.date : today();
  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: formatDay(date) }} />
      <ReviewDayCard key={`${params.id}:${date}`} clientId={params.id} clientName={name} date={date} startEditing />
    </Screen>
  );
}
