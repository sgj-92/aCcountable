import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { Icon } from '@/components/icon';
import { JourneyView } from '@/components/journey-view';
import { Radius } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { today } from '@/lib/dates';
import { loadJourney, rememberJourney } from '@/lib/journey';

/** Your Journey tab: your road so far, today, and the plan ahead. */
export default function JourneyScreen() {
  const c = useTheme();
  const day = today();
  const { data, error, refreshing, refresh } = useAsync(async () => {
    const j = await loadJourney(day);
    rememberJourney(j);
    return j;
  }, day);
  return (
    <JourneyView
      data={data}
      error={error}
      refreshing={refreshing}
      refresh={refresh}
      overline={(days) => (days ? `Day ${days.toLocaleString('en-GB')} of your journey` : 'Your road so far')}
      right={
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/week')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            height: 34,
            paddingHorizontal: 12,
            borderRadius: Radius.pill,
            backgroundColor: pressed ? c.pressed : c.raised,
            marginBottom: 6,
          })}>
          <Icon name="calendar" size={15} color={c.text} />
          <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>This week</Text>
        </Pressable>
      }
      own
      dayActions={[{ label: 'Rate & details', run: (date) => router.push({ pathname: '/journey-day', params: { date } }) }]}
      onSign={() => router.push('/training-plan')}
      footer={(plan) => (plan ? 'The road beyond your plan is yours to write.' : 'Plan training with the coach to see the road ahead.')}
    />
  );
}
