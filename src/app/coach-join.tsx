import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { BrandMark } from '@/components/brand-mark';
import { Button, Card, ErrorText, Field, Screen, Segmented, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { acceptInvite, joinAsCoach, myClients, myCoaches, peekInvite, prettyCode, type Joined, type Kind } from '@/lib/coach';
import { registerForPush, signOut } from '@/lib/push';
import { formatDay } from '@/lib/dates';
import { supabase } from '@/lib/supabase';

/**
 * Where an invite link opens (…/coach-join?code=…), from a client to their coach or between
 * friends. New to aCcountable: create a login here. Already have one: sign in, then accept.
 * Either way the inviter's diary opens next.
 */
export default function CoachJoinScreen() {
  const params = useLocalSearchParams<{ code?: string }>();
  const { session } = useAuth();
  const [code, setCode] = useState(params.code ?? '');
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Who it's from and what it grants, once the code is complete.
  const [invite, setInvite] = useState<{ name: string; mutual: boolean; kind: Kind; from: string | null } | null>(null);
  useEffect(() => {
    const clean = code.toUpperCase().replace(/[\s-]/g, '');
    if (clean.length < 10) return;
    peekInvite(clean)
      .then((i) =>
        setInvite({ name: i.name || i.email || 'Someone', mutual: i.mutual, kind: i.kind, from: i.visibleFrom ?? null }),
      )
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [code]);

  const open = (j: Joined) => {
    myClients(true);
    myCoaches(true);
    registerForPush(true);
    router.replace({ pathname: '/client', params: { id: j.ownerId, name: j.name || j.email || 'Client' } });
  };

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      open(await acceptInvite(code));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const j = await joinAsCoach(code, email.trim(), password);
      const signIn = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signIn.error) throw new Error(signIn.error.message);
      open(j);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/already has an aCcountable login/.test(message)) setMode('existing');
      setError(message);
      setBusy(false);
    }
  }

  async function signInThenAccept() {
    setBusy(true);
    setError(null);
    try {
      const signIn = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signIn.error) throw new Error(signIn.error.message);
      open(await acceptInvite(code));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Invite', headerShown: false }} />
      <View style={{ alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.lg }}>
        <BrandMark />
        <T variant="title" style={{ textAlign: 'center' }}>
          {invite
            ? invite.kind === 'coach'
              ? `${invite.name} invited you as their coach`
              : `${invite.name} invited you to connect`
            : 'You’ve been invited to aCcountable'}
        </T>
        <T variant="footnote" style={{ textAlign: 'center' }}>
          {invite?.mutual
            ? 'You’ll see each other’s diaries, training and weight, and can message each other. Read-only: neither of you can change the other’s, and either can disconnect at any time.'
            : 'You’ll see their diary, training and weight, and can message them. Read-only: you can’t change anything, and they can remove your access at any time.'}
        </T>
        {invite?.from ? (
          <T variant="footnote" style={{ textAlign: 'center', fontWeight: '600' }}>
            {invite.mutual
              ? `You’ll both share from ${formatDay(invite.from)} on: nothing earlier, from either of you.`
              : `${invite.name} shares from ${formatDay(invite.from)} on.`}
          </T>
        ) : null}
      </View>

      <Card style={{ gap: Spacing.md }}>
        <Field
          label="Invite code"
          value={code ? prettyCode(code.toUpperCase().replace(/[\s-]/g, '')) : ''}
          onChangeText={(v) => setCode(v.toUpperCase().replace(/[\s-]/g, ''))}
          autoCapitalize="characters"
          autoCorrect={false}
        />
        {session ? (
          <>
            <T variant="footnote">Signed in as {session.user.email}.</T>
            <Button title="Accept invite" size="L" onPress={accept} loading={busy} disabled={code.length < 8} />
            <Button
              title="Use a different login"
              variant="ghost"
              onPress={() => signOut()}
              disabled={busy}
              style={{ alignSelf: 'center' }}
            />
          </>
        ) : (
          <>
            <Segmented
              value={mode}
              onChange={(v) => {
                setMode(v);
                setError(null);
              }}
              options={[
                { label: 'New to aCcountable', value: 'new' },
                { label: 'I have a login', value: 'existing' },
              ]}
            />
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
            />
            <Field
              label={mode === 'new' ? 'Choose a password (8+ characters)' : 'Password'}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete={mode === 'new' ? 'new-password' : 'current-password'}
            />
            <Button
              title={mode === 'new' ? 'Create login and accept' : 'Sign in and accept'}
              size="L"
              onPress={mode === 'new' ? join : signInThenAccept}
              loading={busy}
              disabled={code.length < 8 || !email.includes('@') || password.length < (mode === 'new' ? 8 : 1)}
            />
          </>
        )}
        <ErrorText message={error} />
      </Card>
    </Screen>
  );
}
