import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { BrandMark } from '@/components/brand-mark';
import { Button, Card, ErrorText, Field, Screen, Segmented, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { acceptInvite, joinAsCoach, myClients, myCoaches, peekInvite, prettyCode, RESET_PASSWORD_URL, setPendingInviteCode, takePendingInviteCode, type Joined, type Kind } from '@/lib/coach';
import { friendlyAuthError } from '@/lib/auth-errors';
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
  // Signing in hit an unconfirmed email, or a wrong password: offer the fix.
  const [stuck, setStuck] = useState<'unconfirmed' | 'password' | null>(null);
  const [emailNote, setEmailNote] = useState<string | null>(null);
  const cleanCode = code.toUpperCase().replace(/[\s-]/g, '');

  /** Emails a confirmation link (or a password reset) and remembers the invite for after. */
  async function sendEmail(kind: 'confirm' | 'reset') {
    setBusy(true);
    setEmailNote(null);
    try {
      await setPendingInviteCode(cleanCode);
      const { error: e } =
        kind === 'confirm' ? await supabase.auth.resend({ type: 'signup', email: email.trim() }) : await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: RESET_PASSWORD_URL });
      if (e) throw e;
      setError(null);
      setEmailNote(
        kind === 'confirm'
          ? `Sent a new confirmation link to ${email.trim()}. Open it on this phone (check Junk too), then come back to this invite. It’s remembered.`
          : `Sent a password reset link to ${email.trim()}. Open it on this phone (check Junk too) and set a new password; the invite is remembered.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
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
    router.replace({ pathname: '/client-journey', params: { id: j.ownerId, name: j.name || j.email || 'Client' } });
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
      // Joining here: nothing left for the sign-in to pick up afterwards.
      await takePendingInviteCode();
      const j = await joinAsCoach(code, email.trim(), password);
      const signIn = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signIn.error) throw new Error(signIn.error.message);
      open(j);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/already has an aCcountable login/.test(message)) {
        setMode('existing');
        setPassword('');
        setError('That email already has an aCcountable login. Sign in with its password below to accept the invite.');
      } else setError(friendlyAuthError(message, 'sign-up').text);
      setBusy(false);
    }
  }

  async function signInThenAccept() {
    setBusy(true);
    setError(null);
    try {
      setStuck(null);
      setEmailNote(null);
      await takePendingInviteCode();
      const signIn = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signIn.error) {
        const f = friendlyAuthError(signIn.error.message, 'sign-in');
        setStuck(f.unconfirmed ? 'unconfirmed' : /wrong email or password/i.test(f.text) ? 'password' : null);
        throw new Error(f.text);
      }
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
                setStuck(null);
                setEmailNote(null);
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
            {mode === 'existing' ? (
              stuck === 'unconfirmed' ? (
                <Button title="Resend confirmation email" variant="secondary" onPress={() => sendEmail('confirm')} disabled={busy || !email.includes('@')} />
              ) : (
                <Button
                  title="Forgot password?"
                  variant={stuck === 'password' ? 'secondary' : 'ghost'}
                  onPress={() => sendEmail('reset')}
                  disabled={busy || !email.includes('@')}
                  style={stuck === 'password' ? undefined : { alignSelf: 'center' }}
                />
              )
            ) : null}
          </>
        )}
        <ErrorText message={error} />
        {emailNote ? <T variant="footnote">{emailNote}</T> : null}
      </Card>
    </Screen>
  );
}
