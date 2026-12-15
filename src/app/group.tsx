import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Share, View } from 'react-native';

import { DayField } from '@/components/day-field';
import { Avatar } from '@/components/member-card';
import { showMenu } from '@/components/menu';
import { Overline } from '@/components/sheet';
import { Button, Card, Chip, Divider, ErrorText, Field, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { formatDay, today } from '@/lib/dates';
import {
  groupInviteMessage,
  leaveGroup,
  listGroups,
  prettyGroupCode,
  removeMember,
  renameGroup,
  replaceGroupCode,
  setGroupShareFrom,
} from '@/lib/groups';

/** A group's code and members, what it sees of yours, and leaving it. */
export default function GroupSheet() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useAsync(async () => (await listGroups()).find((g) => g.id === id) ?? null, `group:${id}`);
  const [name, setName] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!data) {
    return (
      <Screen padTop={false}>
        {error ? <ErrorText message={error} /> : data === null ? <T variant="footnote">You’re not in this group any more.</T> : <Loading />}
      </Screen>
    );
  }
  const g = data;
  const owner = g.role === 'owner';
  const shownFrom = from === undefined ? g.visibleFrom : from;
  const shareChanged = from !== undefined && from !== g.visibleFrom;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const message = groupInviteMessage(g.name, g.code);
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !('share' in navigator)) throw new Error('no share');
      await Share.share({ message });
    } catch {
      Alert.alert('Send this', message);
    }
  }

  const confirm = (title: string, message: string, action: string, fn: () => void) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: action, style: 'destructive', onPress: fn },
    ]);

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: g.name }} />

      <Card hero style={{ alignItems: 'center', gap: Spacing.sm }}>
        <Overline>Group code</Overline>
        <T style={{ fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: 2 }} color={c.text}>
          {prettyGroupCode(g.code)}
        </T>
        <T variant="footnote" style={{ textAlign: 'center' }}>
          Anyone with it can join. New people can use it as their invite code when they sign up.
        </T>
        <Button title="Send the invite" onPress={share} style={{ alignSelf: 'stretch' }} />
        {owner ? (
          <Button
            title="Make a new code"
            variant="ghost"
            size="S"
            onPress={() =>
              confirm('Make a new code?', 'The current code will stop working. People already in the group stay in it.', 'New code', () =>
                run(() => replaceGroupCode(g.id)),
              )
            }
          />
        ) : null}
      </Card>

      <Overline>{`Members · ${g.members.length}`}</Overline>
      <Card style={{ gap: Spacing.md }}>
        {g.members.map((m, i) => (
          <View key={m.id} style={{ gap: Spacing.md }}>
            {i ? <Divider /> : null}
            <Row gap={Spacing.md}>
              <Avatar id={m.id} name={m.you ? m.name || 'You' : m.name} size={36} />
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '600' }}>
                  {m.you ? 'You' : m.name || 'Someone'}
                  {m.role === 'owner' ? <T variant="footnote"> · owner</T> : null}
                </T>
                <T variant="footnote">Joined {formatDay(m.joinedAt.slice(0, 10))}</T>
              </View>
              {owner && !m.you ? (
                <Button
                  title="Remove"
                  variant="ghost"
                  size="S"
                  onPress={() =>
                    showMenu(
                      [
                        {
                          label: `Remove ${m.name || 'them'} from the group`,
                          destructive: true,
                          onPress: () => run(() => removeMember(g.id, m.id)),
                        },
                      ],
                      m.name || undefined,
                    )
                  }
                />
              ) : null}
            </Row>
          </View>
        ))}
      </Card>

      <Overline>The group sees your diary</Overline>
      <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
        <Chip label={shownFrom ? `From ${formatDay(shownFrom)}` : 'From a date'} active={!!shownFrom} onPress={() => setFrom(shownFrom ?? today())} />
        <Chip label="Everything" active={!shownFrom} onPress={() => setFrom(null)} />
      </Row>
      {shownFrom ? <DayField label="From" value={shownFrom} onChange={setFrom} chips={false} max={today()} /> : null}
      <T variant="footnote">
        Food, training, steps and weigh-ins {shownFrom ? `from ${formatDay(shownFrom)} on` : 'including everything you’ve logged'}.
      </T>
      {shareChanged ? <Button title="Save" onPress={() => run(async () => { await setGroupShareFrom(g.id, from ?? null); setFrom(undefined); })} loading={busy} /> : null}

      {owner ? (
        <>
          <Overline>Name</Overline>
          <Field label="Group name" value={name ?? g.name} onChangeText={setName} maxLength={60} />
          {name != null && name.trim() && name.trim() !== g.name ? (
            <Button title="Rename" variant="secondary" onPress={() => run(async () => { await renameGroup(g.id, name); setName(null); })} loading={busy} />
          ) : null}
        </>
      ) : null}

      <ErrorText message={problem} />
      <Button
        title="Leave group"
        variant="danger"
        style={{ marginTop: Spacing.lg }}
        onPress={() =>
          confirm(
            `Leave ${g.name}?`,
            g.members.length === 1
              ? 'You’re the only one in it, so the group will be deleted.'
              : 'They won’t see your diary any more, and you won’t see theirs. You can join again with the code.',
            'Leave',
            () =>
              run(async () => {
                await leaveGroup(g.id);
                router.back();
              }),
          )
        }
      />
    </Screen>
  );
}
