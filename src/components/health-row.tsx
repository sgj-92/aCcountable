import { useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { Button, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Profile } from '@/lib/api';
import {
  connectHealth,
  disconnectHealth,
  getOtherAs,
  healthEnabled,
  healthName,
  healthWritesWeight,
  lastHealthSync,
  setOtherAs,
  syncHealth,
  type HealthSyncResult,
} from '@/lib/health-sync';
import { ACTIVITY_LABELS, type Activity } from '@/lib/nutrition';

const ago = (d: Date) => {
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

const summary = (r: HealthSyncResult) =>
  [
    r.workouts ? `${r.workouts} workout${r.workouts === 1 ? '' : 's'}` : null,
    r.confirmed ? `${r.confirmed} session${r.confirmed === 1 ? '' : 's'} confirmed` : null,
    r.added ? `${r.added} session${r.added === 1 ? '' : 's'} added` : null,
    r.merged ? `${r.merged} double-counted workout${r.merged === 1 ? '' : 's'} fixed` : null,
    r.weighIns ? `${r.weighIns} weigh-in${r.weighIns === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(', ') || 'Nothing new';

/** Profile row: link Apple Health (iPhone) or Health Connect (Android). Not shown on the web. */
export function HealthRow({ profile }: { profile: Profile }) {
  const c = useTheme();
  const [on, setOn] = useState<boolean | null>(null);
  const [last, setLast] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [otherAs, setOtherAsState] = useState<Activity | null>(null);

  useEffect(() => {
    healthEnabled().then(setOn);
    lastHealthSync().then(setLast);
    getOtherAs().then(setOtherAsState);
  }, []);

  // Watches log sports they don't know (padel on an Apple Watch) as "Other".
  const pickOtherAs = () =>
    showMenu(
      [
        ...(Object.keys(ACTIVITY_LABELS) as Activity[])
          .filter((a) => a !== 'other')
          .map((a) => ({ label: ACTIVITY_LABELS[a], onPress: () => setOtherAs(a).then(() => setOtherAsState(a)) })),
        { label: 'Leave as Other', onPress: () => setOtherAs(null).then(() => setOtherAsState(null)) },
      ],
      `${healthName}’s “Other” workouts are…`,
    );

  if (!healthName) return null;

  async function connect() {
    setBusy(true);
    try {
      const ok = await connectHealth();
      if (!ok) {
        Alert.alert(
          `Couldn’t link ${healthName}`,
          Platform.OS === 'android'
            ? 'Health Connect needs to be installed and allowed for aCcountable. Open Health Connect → App permissions → aCcountable.'
            : 'Allow aCcountable in Settings → Health → Data Access & Devices → aCcountable.',
          [{ text: 'OK' }, ...(Platform.OS === 'ios' ? [{ text: 'Open Settings', onPress: () => Linking.openSettings() }] : [])],
        );
        return;
      }
      setOn(true);
      const r = await syncHealth(profile, true);
      if (r) setNote(`First sync: ${summary(r)}.`);
      setLast(await lastHealthSync());
    } catch (e) {
      Alert.alert(`Couldn’t link ${healthName}`, e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setBusy(true);
    try {
      const r = await syncHealth(profile, true);
      setNote(r ? `${summary(r)}.` : null);
      setLast(await lastHealthSync());
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function turnOff() {
    Alert.alert(`Unlink ${healthName}?`, 'aCcountable stops reading workouts and weight and stops writing your food. What’s already in aCcountable stays.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unlink',
        style: 'destructive',
        onPress: async () => {
          await disconnectHealth();
          setOn(false);
          setLast(null);
          setNote(null);
        },
      },
    ]);
  }

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingVertical: Spacing.sm, gap: Spacing.sm }}>
      <Row gap={Spacing.md} style={{ minHeight: 40 }}>
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={16} color={on ? c.good : c.text3} strokeWidth={2.4} />
        </View>
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '600' }}>{healthName}</T>
          <T variant="footnote">
            {on == null
              ? 'Checking…'
              : on
                ? `Linked: workouts and weight in, your ${healthWritesWeight ? 'food and weigh-ins' : 'food'} out${last ? ` · synced ${ago(last)}` : ''}`
                : `Workouts and weight in, your daily food${healthWritesWeight ? ' and weigh-ins' : ''} out`}
          </T>
        </View>
      </Row>
      {note ? <T variant="footnote">{note}</T> : null}
      {on ? (
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <T variant="footnote" style={{ flex: 1 }}>
            “Other” workouts count as{' '}
            <T variant="footnote" style={{ fontWeight: '700' }} color={c.text}>
              {otherAs ? ACTIVITY_LABELS[otherAs] : 'Other'}
            </T>
          </T>
          <Pressable accessibilityRole="button" accessibilityLabel="Change what Other workouts count as" hitSlop={8} onPress={pickOtherAs}>
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '700' }}>
              Change
            </T>
          </Pressable>
        </Row>
      ) : null}
      {on ? (
        <Row gap={Spacing.sm}>
          <Button title="Sync now" variant="secondary" size="S" onPress={syncNow} loading={busy} style={{ flex: 1 }} />
          <Button title="Unlink" variant="ghost" size="S" onPress={turnOff} disabled={busy} style={{ flex: 1 }} />
        </Row>
      ) : on === false ? (
        <Button title={`Link ${healthName}`} size="M" onPress={connect} loading={busy} />
      ) : null}
    </View>
  );
}
