import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';

import { CollapsibleSection } from '@/components/collapsible-section';
import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { Overline } from '@/components/sheet';
import { Button, Row, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { addAccount, forgetAccount, savedAccounts, switchAccount } from '@/lib/accounts';

type Account = { id: string; email: string | null };

function useAccounts() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const load = useCallback(() => {
    savedAccounts().then(setAccounts);
  }, []);
  useFocusEffect(load);
  return { accounts, load };
}

function useSwitch(after: () => void) {
  const [switching, setSwitching] = useState<string | null>(null);
  const go = (a: Account) => {
    setSwitching(a.id);
    // On success the app restarts as that account.
    switchAccount(a.id).catch((e) => {
      setSwitching(null);
      after();
      Alert.alert('Couldn’t switch', e instanceof Error ? e.message : String(e));
    });
  };
  return { switching, go };
}

function AccountRow({ account, current, busy, onPress, onMore }: { account: Account; current: boolean; busy: boolean; onPress?: () => void; onMore?: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={current ? `${account.email}, signed in` : `Switch to ${account.email}`}
      disabled={current || !onPress}
      onPress={onPress}
      onLongPress={onMore}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        minHeight: 52,
        paddingHorizontal: Spacing.md,
        borderRadius: Radius.md,
        backgroundColor: pressed ? c.pressed : c.raised,
      })}>
      <Icon name="person" size={20} color={current ? c.accentText : c.text2} />
      <View style={{ flex: 1 }}>
        <T style={{ fontWeight: '600' }} numberOfLines={1}>
          {account.email ?? 'Account'}
        </T>
        <T variant="footnote">{current ? 'Signed in' : 'Tap to switch'}</T>
      </View>
      {busy ? (
        <ActivityIndicator color={c.text2} />
      ) : current ? (
        <Icon name="check" size={18} color={c.accentText} strokeWidth={2.6} />
      ) : onMore ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Options for ${account.email}`} hitSlop={10} onPress={onMore}>
          <Icon name="more" size={20} color={c.text3} />
        </Pressable>
      ) : (
        <Icon name="chevron-right" size={18} color={c.text3} />
      )}
    </Pressable>
  );
}

/**
 * Profile: the accounts signed in on this phone (your own and a coach or test one, say). Tap one to
 * switch to it; "Add an account" signs in to another without signing this one out.
 */
export function AccountsCard() {
  const { session } = useAuth();
  const me = session?.user.id;
  const { accounts, load } = useAccounts();
  const { switching, go } = useSwitch(load);
  const list = accounts.some((a) => a.id === me) || !me ? accounts : [{ id: me, email: session?.user.email ?? null }, ...accounts];
  const others = list.length - 1;

  const more = (a: Account) =>
    showMenu(
      [
        { label: `Switch to ${a.email ?? 'this account'}`, onPress: () => go(a) },
        { label: 'Remove from this phone', destructive: true, onPress: () => forgetAccount(a.id).then(load) },
      ],
      a.email ?? undefined,
    );

  return (
    <CollapsibleSection
      id="profile-accounts"
      title="Accounts"
      icon="person"
      summary={others > 0 ? `${list.length} on this phone` : `Signed in as ${session?.user.email ?? 'you'}`}>
      <T variant="footnote">
        Keep more than one account on this phone, such as your own and a coach or test account, and switch between them
        without signing in each time.
      </T>
      <View style={{ gap: Spacing.sm }}>
        {list.map((a) => (
          <AccountRow
            key={a.id}
            account={a}
            current={a.id === me}
            busy={switching === a.id}
            onPress={switching ? undefined : () => go(a)}
            onMore={a.id === me || switching ? undefined : () => more(a)}
          />
        ))}
      </View>
      <Button
        title="Add an account"
        icon="＋"
        variant="secondary"
        disabled={!!switching}
        onPress={() =>
          Alert.alert('Add an account?', 'You’ll go to the sign-in screen. This account stays on the phone, so you can switch back to it.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Continue', onPress: () => addAccount().catch(() => {}) },
          ])
        }
      />
    </CollapsibleSection>
  );
}

/** Sign-in screen: accounts already on this phone, to go back to one instead of signing in. */
export function SavedAccountsList() {
  const { accounts, load } = useAccounts();
  const { switching, go } = useSwitch(load);
  if (accounts.length === 0) return null;
  return (
    <View style={{ gap: Spacing.sm }}>
      <Overline>On this phone</Overline>
      {accounts.map((a) => (
        <AccountRow key={a.id} account={a} current={false} busy={switching === a.id} onPress={switching ? undefined : () => go(a)} />
      ))}
      <Row style={{ justifyContent: 'center', paddingTop: Spacing.xs }}>
        <T variant="footnote">Or sign in to another account below.</T>
      </Row>
    </View>
  );
}
