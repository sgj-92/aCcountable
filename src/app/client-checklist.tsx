import { useLocalSearchParams } from 'expo-router';

import { ChecklistEditor } from '@/components/coach-checklist';
import { Screen, T } from '@/components/ui';
import { today } from '@/lib/dates';

/** A coach's expectations and checklist for a client, opened from their Journey. */
export default function ClientChecklistScreen() {
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const name = params.name || 'your client';
  const date = today();
  return (
    <Screen padTop={false}>
      <T variant="footnote" style={{ paddingHorizontal: 4 }}>
        Items can be daily, on some days each week, or weekly. {name} ticks them off on Today and on their Journey, and you see how each day went on their road.
      </T>
      <ChecklistEditor key={`checklist:${params.id}:${date}`} clientId={params.id} clientName={name} date={date} />
    </Screen>
  );
}
