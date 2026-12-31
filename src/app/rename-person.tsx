import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { FOOTER_SPACE, SheetFooter } from '@/components/sheet';
import { Button, ErrorText, Field, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { myClients, myCoaches } from '@/lib/coach';
import { nicknameOf, setNickname } from '@/lib/nicknames';

/** Your own name for someone you're connected with, used everywhere in the app (only you see it). */
export default function RenamePersonScreen() {
  const c = useTheme();
  const me = useAuth().session?.user.id ?? '';
  const params = useLocalSearchParams<{ id: string; name?: string; email?: string }>();
  const current = nicknameOf(params.id);
  const shown = params.name && params.name !== params.email ? params.name : '';
  const [name, setName] = useState(current ?? shown);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(value: string) {
    setBusy(true);
    setError(null);
    try {
      await setNickname(me, params.id, value);
      // Lists of people are kept for the session: load them again with the new name.
      myCoaches(true);
      myClients(true);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.lg}>
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          What you call them in aCcountable: your people, messages, their diary and Journey, checklists, reviews and
          notifications. Only you see this name.
        </T>
        <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Jermaine" maxLength={40} autoFocus />
        {params.email ? (
          <T variant="footnote" style={{ paddingHorizontal: 4 }}>
            {`Their email: ${params.email}`}
          </T>
        ) : null}
        <ErrorText message={error} />
        {current ? (
          <Button title="Use their own name" variant="ghost" onPress={() => save('')} disabled={busy} style={{ alignSelf: 'center' }} />
        ) : null}
      </Screen>
      <SheetFooter>
        <Button title="Save" size="L" onPress={() => save(name)} loading={busy} disabled={!name.trim() || name.trim() === current} />
      </SheetFooter>
    </View>
  );
}
