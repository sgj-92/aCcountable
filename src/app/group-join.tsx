import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Overline } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Field, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useProfile } from '@/hooks/use-profile';
import { updateProfile } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { joinGroup, peekGroupCode, pickGroup, setPendingGroupCode } from '@/lib/groups';
import { registerForPush } from '@/lib/push';

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Join a group with its code. Invite links open here signed in or not: signed out, it creates
 * your login with the code (which also puts you in the group) or signs you in, then joins.
 */
export default function JoinGroupScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  const { session } = useAuth();
  const signedIn = !!session;
  const [code, setCode] = useState(params.code ?? '');
  const [peek, setPeek] = useState<{ code: string; name: string; members: number } | null>(null);
  const [history, setHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  // The group knows you by your profile name: ask for one if it's not set.
  const { profile, reload: reloadProfile } = useProfile();
  const needsName = !!profile && !profile.display_name?.trim();
  const [myName, setMyName] = useState('');
  const saveName = async () => {
    if (!needsName || !profile) return;
    await updateProfile(profile.id, { display_name: myName.trim() });
    reloadProfile();
  };
  const [error, setError] = useState<string | null>(null);
  const cleaned = clean(code);
  const found = peek && peek.code === cleaned ? peek : null;

  // Who the code is for, once it's a whole code.
  useEffect(() => {
    if (cleaned.length !== 8) return;
    let live = true;
    const t = setTimeout(() => {
      peekGroupCode(cleaned).then((p) => {
        if (!live) return;
        setPeek(p ? { code: cleaned, ...p } : null);
        setError(p ? null : 'No group has that code. Check it with whoever sent it.');
      });
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [cleaned]);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      await saveName();
      const r = await joinGroup(cleaned, history);
      await pickGroup(r.group.id);
      registerForPush(true);
      router.dismissTo({ pathname: '/community', params: { group: r.group.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function toSignIn(mode: 'sign-up' | 'sign-in') {
    await setPendingGroupCode(cleaned);
    router.replace({ pathname: '/sign-in', params: { code: cleaned, mode } });
  }

  return (
    <Screen padTop={!signedIn}>
      <Stack.Screen options={{ title: 'Join a group' }} />
      {signedIn ? null : <T variant="largeTitle">Join a group</T>}
      <Field
        label="Group code"
        value={code}
        onChangeText={(v) => {
          setCode(v);
          setError(null);
        }}
        placeholder="K7QM-3XPA"
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        autoFocus={!params.code}
        maxLength={12}
      />
      {found ? (
        <Card hero style={{ gap: Spacing.sm }}>
          <T variant="title">{found.name}</T>
          <T variant="footnote">
            {found.members} member{found.members === 1 ? '' : 's'}. Everyone in it sees each other’s food diary,
            training, steps and weigh-ins (actual weight), and can high-five a good day.
          </T>
        </Card>
      ) : null}

      {found && signedIn ? (
        <View style={{ gap: Spacing.sm }}>
          <Overline>The group sees your diary</Overline>
          <Row gap={Spacing.sm}>
            <Chip label="From today" active={!history} onPress={() => setHistory(false)} />
            <Chip label="Everything I’ve logged" active={history} onPress={() => setHistory(true)} />
          </Row>
          <T variant="footnote">You can change this, or leave the group, at any time.</T>
          {needsName ? (
            <Field label="Your name" value={myName} onChangeText={setMyName} placeholder="What the group calls you" maxLength={40} />
          ) : null}
        </View>
      ) : null}

      <ErrorText message={error} />
      {signedIn ? (
        <Button title={found ? `Join ${found.name}` : 'Join'} size="L" onPress={join} loading={busy} disabled={!found || (needsName && !myName.trim())} />
      ) : (
        <>
          <Button title="Create a login and join" size="L" onPress={() => toSignIn('sign-up')} disabled={!found} />
          <Button title="I already have a login" variant="secondary" onPress={() => toSignIn('sign-in')} disabled={!found} />
        </>
      )}
    </Screen>
  );
}
