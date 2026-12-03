import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, Share, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Button, Card, ErrorText, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  cancelInvite,
  createInvite,
  getAccess,
  inviteLink,
  myClients,
  prettyCode,
  removeCoach,
  type CoachAccess,
  type Person,
} from '@/lib/coach';
import { formatDay } from '@/lib/dates';

const who = (p: Person) => p.name || p.email || 'Someone';

async function shareInvite(code: string) {
  const link = inviteLink(code);
  const message = `I’d like you to see my food and training in aCcountable. Open this link to get access (it works once, for 7 days): ${link}\n\nInvite code: ${prettyCode(code)}`;
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !('share' in navigator)) throw new Error('no share');
    await Share.share({ message });
  } catch {
    Alert.alert('Send this to your coach', `${link}\n\nInvite code: ${prettyCode(code)}`);
  }
}

/** Profile: who can see your diary, invites to send, and (if you coach) your clients. */
export function CoachAccessCard() {
  const c = useTheme();
  const [access, setAccess] = useState<CoachAccess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    getAccess()
      .then((a) => {
        setAccess(a);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    load();
  }, []);

  async function invite() {
    setBusy(true);
    setError(null);
    try {
      const { code } = await createInvite();
      await load();
      await shareInvite(code);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const confirmRemove = (p: Person) =>
    Alert.alert(`Remove ${who(p)}?`, 'They’ll no longer see your diary, training or weight.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeCoach(p.id).then(load).catch(() => {}) },
    ]);

  return (
    <>
      <Overline>Coach access</Overline>
      <Card style={{ gap: Spacing.md }}>
        <T variant="footnote">
          Let a coach or PT see your diary, training and weight, live and read-only. They sign in to aCcountable (on the web
          or the app) and can’t change anything. Remove them at any time.
        </T>
        {access?.coaches.map((p) => (
          <Row key={p.id} gap={Spacing.md} style={{ minHeight: 44 }}>
            <Icon name="person" size={20} color={c.good} />
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '600' }} numberOfLines={1}>
                {who(p)}
              </T>
              <T variant="footnote">Can see your diary · since {formatDay(p.since.slice(0, 10))}</T>
            </View>
            <Button title="Remove" variant="ghost" size="S" onPress={() => confirmRemove(p)} />
          </Row>
        ))}
        {access?.invites.map((i) => (
          <Row key={i.code} gap={Spacing.md} style={{ minHeight: 44 }}>
            <Icon name="clock" size={20} color={c.text3} />
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>{prettyCode(i.code)}</T>
              <T variant="footnote">Invite not used yet · until {formatDay(i.expiresAt.slice(0, 10))}</T>
            </View>
            <Button title="Share" variant="secondary" size="S" onPress={() => shareInvite(i.code)} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel this invite"
              hitSlop={8}
              onPress={() => cancelInvite(i.code).then(load).catch(() => {})}>
              <Icon name="close" size={18} color={c.text3} />
            </Pressable>
          </Row>
        ))}
        <Button title="Invite a coach" icon="＋" onPress={invite} loading={busy} />
        <ErrorText message={error} />
      </Card>
      {access?.clients.length ? <ClientsCard clients={access.clients} /> : null}
    </>
  );
}

/** "Your clients": people whose diary you can see as their coach. Shown on Today and Profile. */
export function ClientsCard({ clients }: { clients?: Person[] }) {
  const c = useTheme();
  const [fetched, setFetched] = useState<Person[]>([]);
  useEffect(() => {
    if (!clients) myClients().then(setFetched);
  }, [clients]);
  const list = clients ?? fetched;
  if (list.length === 0) return null;
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      <View style={{ paddingTop: Spacing.sm }}>
        <Overline>Your clients</Overline>
      </View>
      {list.map((p, i) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          accessibilityLabel={`Open ${who(p)}’s diary`}
          onPress={() => router.push({ pathname: '/client', params: { id: p.id, name: who(p) } })}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
            minHeight: 52,
            borderTopWidth: i === 0 ? 0 : 1,
            borderTopColor: c.line,
            opacity: pressed ? 0.6 : 1,
          })}>
          <Icon name="person" size={20} color={c.accentText} />
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: '600' }} numberOfLines={1}>
              {who(p)}
            </T>
            <T variant="footnote">Diary, training and weight</T>
          </View>
          <Icon name="chevron-right" size={18} color={c.text3} />
        </Pressable>
      ))}
    </Card>
  );
}
