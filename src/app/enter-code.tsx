import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { Button, Card, ErrorText, Field, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { formatDay } from '@/lib/dates';
import { acceptInvite, myClients, myCoaches, peekInvite, prettyCode, type Kind } from '@/lib/coach';
import { peekGroupCode } from '@/lib/groups';
import { registerForPush } from '@/lib/push';

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Invite codes (from Invite someone) are 10 characters, e.g. K7QM-3XPA-WN; group codes are 8. */
const INVITE_LENGTH = 10;
const GROUP_LENGTH = 8;

type Found =
  | { kind: 'invite'; code: string; name: string; mutual: boolean; role: Kind; from: string | null }
  | { kind: 'group'; code: string; name: string; members: number };

/**
 * For people who already have a login: type the code someone sent (an invite to connect, or a
 * group's code) and connect here, without opening the link.
 */
export default function EnterCode() {
  const params = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState(clean(params.code ?? ''));
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Look the code up once it's whole.
  useEffect(() => {
    if (code.length !== INVITE_LENGTH && code.length !== GROUP_LENGTH) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        if (code.length === INVITE_LENGTH) {
          const i = await peekInvite(code);
          if (live)
            setFound({ kind: 'invite', code, name: i.name || i.email || 'Someone', mutual: i.mutual, role: i.kind, from: i.visibleFrom ?? null });
        } else {
          const g = await peekGroupCode(code);
          if (!live) return;
          if (g) setFound({ kind: 'group', code, ...g });
          else setError('No group or invite has that code. Check it with whoever sent it.');
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [code]);

  const shown = found && found.code === code ? found : null;

  async function connect() {
    if (!shown) return;
    if (shown.kind === 'group') {
      router.replace({ pathname: '/group-join', params: { code: shown.code } });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const j = await acceptInvite(shown.code);
      myClients(true);
      myCoaches(true);
      registerForPush(true);
      router.replace({ pathname: '/client-journey', params: { id: j.ownerId, name: j.name || j.email || 'Client' } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: 'Enter a code' }} />
      <T variant="footnote">
        Got an invite code from someone, or a group’s code? Enter it here to connect. Ask them to tap Invite someone in Your people if they haven’t
        made one yet.
      </T>
      <Field
        label="Code"
        value={code.length ? prettyCode(code) : ''}
        onChangeText={(v) => {
          setCode(clean(v).slice(0, 16));
          setError(null);
        }}
        placeholder="XXXX-XXXX-XX"
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
      />
      {shown ? (
        <Card style={{ gap: Spacing.sm }}>
          {shown.kind === 'invite' ? (
            <>
              <T style={{ fontWeight: '600' }}>
                {shown.role === 'coach' ? `${shown.name} invited you as their coach` : `${shown.name} invited you to connect`}
              </T>
              <T variant="footnote">
                {shown.mutual
                  ? 'You’ll see each other’s diaries, training and weight, and can message each other. Read-only, and either of you can disconnect at any time.'
                  : 'You’ll see their diary, training and weight, and can message them. Read-only, and they can remove your access at any time.'}
              </T>
              {shown.from ? (
                <T variant="footnote" style={{ fontWeight: '600' }}>
                  {shown.mutual ? `You’ll both share from ${formatDay(shown.from)} on.` : `${shown.name} shares from ${formatDay(shown.from)} on.`}
                </T>
              ) : null}
            </>
          ) : (
            <>
              <T style={{ fontWeight: '600' }}>{shown.name}</T>
              <T variant="footnote">
                A group with {shown.members} {shown.members === 1 ? 'member' : 'members'}. Next you choose what to share with it.
              </T>
            </>
          )}
        </Card>
      ) : null}
      <ErrorText message={error} />
      <Button
        title={shown?.kind === 'group' ? 'Continue' : shown ? `Connect with ${shown.name}` : 'Connect'}
        size="L"
        onPress={connect}
        loading={busy}
        disabled={!shown}
      />
    </Screen>
  );
}
