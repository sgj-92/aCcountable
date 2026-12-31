import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { describeReminder } from '@/lib/coach-reminder-logic';
import { getCoachReminder } from '@/lib/coach-reminders';

/** On a client's screen: your reminder to check in with them, or a way to set one. */
export function CheckinReminderRow({ clientId, name }: { clientId: string; name: string }) {
  const c = useTheme();
  const { data } = useAsync(() => getCoachReminder(clientId).catch(() => null), `coach-reminder:${clientId}`);
  const on = !!data?.enabled;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/checkin-reminder', params: { id: clientId, name } })}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        padding: Spacing.lg,
        borderRadius: Radius.lg,
        backgroundColor: pressed ? c.pressed : c.surface,
      })}>
      <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accentBg : c.raised }}>
        <T style={{ fontSize: 17 }}>🔔</T>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '600' }}>{on ? 'Check-in reminder' : `Remind me to check in with ${name}`}</T>
        <T variant="footnote">{on && data ? describeReminder(data) : data && !data.enabled ? 'Off' : 'At the end of their day, or any time you like'}</T>
      </View>
      <Icon name="chevron-right" size={16} color={c.text3} />
    </Pressable>
  );
}
