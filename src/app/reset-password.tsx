import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { BrandMark } from '@/components/brand-mark';
import { Button, Card, ErrorText, Field, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { supabase } from '@/lib/supabase';

/** A password-reset link was opened in this browser: set below, in case the page restarts. */
const FLAG = 'pw-recovery';

type Stage = { kind: 'checking' } | { kind: 'form' } | { kind: 'done' } | { kind: 'bad'; why: string };

function readHash(): Record<string, string> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return {};
  return Object.fromEntries(new URLSearchParams(window.location.hash.replace(/^#/, '')));
}

function firstStage(h: Record<string, string>): Stage {
  if (h.error_description || h.error) {
    const why = (h.error_description ?? h.error ?? '').replace(/\+/g, ' ');
    return {
      kind: 'bad',
      why: /expired|invalid/i.test(why)
        ? 'This reset link has expired or was already used. Ask for a new one from the app’s sign-in screen (Forgot password?).'
        : why || 'This reset link didn’t work.',
    };
  }
  if (h.access_token && h.refresh_token) return { kind: 'checking' };
  let flagged = false;
  try {
    flagged = typeof window !== 'undefined' && window.sessionStorage.getItem(FLAG) === '1';
  } catch {
    flagged = false;
  }
  return flagged ? { kind: 'form' } : { kind: 'bad', why: 'Open this page from the link in your password reset email.' };
}

/**
 * Where a password-reset email lands (on the website, https://accountable-app.expo.app/reset-password):
 * signs in with the link's one-time tokens and asks for a new password. Then sign in on the phone
 * with it.
 */
export default function ResetPassword() {
  const { session } = useAuth();
  // What the link says, read once: an error, one-time tokens to sign in with, or nothing (a reload).
  const [link] = useState(readHash);
  const [stage, setStage] = useState<Stage>(() => firstStage(link));
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!link.access_token || !link.refresh_token) return;
    try {
      window.sessionStorage.setItem(FLAG, '1');
    } catch {
      // private browsing: fine
    }
    supabase.auth.setSession({ access_token: link.access_token, refresh_token: link.refresh_token }).then(({ error: e }) => {
      window.history.replaceState(null, '', window.location.pathname);
      setStage(e ? { kind: 'bad', why: 'This reset link has expired or was already used. Ask for a new one from the app’s sign-in screen.' } : { kind: 'form' });
    });
  }, [link]);

  const problem =
    password.length < 8 ? 'Use at least 8 characters.' : password !== again ? 'The two passwords don’t match.' : null;

  async function save() {
    if (problem) return;
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (e) {
      setError(/different from the old/i.test(e.message) ? 'Choose a password different from your old one.' : e.message);
      return;
    }
    try {
      window.sessionStorage.removeItem(FLAG);
    } catch {
      // fine
    }
    setStage({ kind: 'done' });
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Reset password', headerShown: false }} />
      <View style={{ alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.lg }}>
        <BrandMark />
        <T variant="title" style={{ textAlign: 'center' }}>
          {stage.kind === 'done' ? 'Password changed' : 'Choose a new password'}
        </T>
        {stage.kind === 'form' && session?.user.email ? <T variant="footnote">For {session.user.email}</T> : null}
      </View>
      {stage.kind === 'checking' ? (
        <T variant="footnote" style={{ textAlign: 'center' }}>
          Checking the link…
        </T>
      ) : stage.kind === 'bad' ? (
        <Card>
          <T>{stage.why}</T>
        </Card>
      ) : stage.kind === 'done' ? (
        <Card style={{ gap: Spacing.sm }}>
          <T>Sign in on your phone with the new password. If you were accepting an invite, it carries on once you’re signed in.</T>
        </Card>
      ) : (
        <Card style={{ gap: Spacing.md }}>
          <Field label="New password (8+ characters)" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
          <Field label="Again" value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
          <Button title="Save password" size="L" onPress={save} loading={busy} disabled={!!problem} />
          <ErrorText message={error ?? (password && again ? problem : null)} />
        </Card>
      )}
    </Screen>
  );
}
