import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Share, View } from 'react-native';

import { Overline } from '@/components/sheet';
import { Button, Card, ErrorText, Field, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useProfile } from '@/hooks/use-profile';
import { updateProfile } from '@/lib/api';
import { useTheme } from '@/hooks/use-theme';
import { createGroup, groupInviteMessage, pickGroup, prettyGroupCode } from '@/lib/groups';
import { registerForPush } from '@/lib/push';

/** Start a group, then send its code to the people you want in it. */
export default function NewGroupSheet() {
  const c = useTheme();
  const [name, setName] = useState('');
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
  const [made, setMade] = useState<{ id: string; name: string; code: string } | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      await saveName();
      const g = await createGroup(name);
      await pickGroup(g.id);
      registerForPush(true);
      setMade(g);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (!made) return;
    const message = groupInviteMessage(made.name, made.code);
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !('share' in navigator)) throw new Error('no share');
      await Share.share({ message });
    } catch {
      Alert.alert('Send this', message);
    }
  }

  if (made) {
    return (
      <Screen padTop={false}>
        <Stack.Screen options={{ title: made.name }} />
        <Card hero style={{ alignItems: 'center', gap: Spacing.md }}>
          <Overline>Group code</Overline>
          <T style={{ fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: 2 }} color={c.text}>
            {prettyGroupCode(made.code)}
          </T>
          <T variant="footnote" style={{ textAlign: 'center' }}>
            Send it to the people you want in {made.name}. They join with it in Community, or use it as their invite
            code when they sign up.
          </T>
        </Card>
        <Button title="Send the invite" size="L" onPress={share} />
        <Button
          title="Done"
          variant="secondary"
          onPress={() => {
            router.back();
            router.navigate({ pathname: '/community', params: { group: made.id } });
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: 'Start a group' }} />
      <Field
        label="Group name"
        value={name}
        onChangeText={setName}
        placeholder="Padel & protein"
        autoFocus
        maxLength={60}
        returnKeyType="go"
        onSubmitEditing={() => name.trim() && create()}
      />
      {needsName ? (
        <Field label="Your name" value={myName} onChangeText={setMyName} placeholder="What the group calls you" maxLength={40} />
      ) : null}
      <View style={{ gap: Spacing.sm, paddingHorizontal: 4 }}>
        <T variant="footnote">
          Everyone in the group sees each other’s food diary, training, steps and weigh-ins (actual weight), from the
          day they join. You can leave whenever you like.
        </T>
      </View>
      <ErrorText message={error} />
      <Button title="Create group" size="L" onPress={create} loading={busy} disabled={!name.trim() || (needsName && !myName.trim())} />
    </Screen>
  );
}
