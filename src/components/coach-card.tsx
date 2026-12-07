import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, Pressable, Share, View } from 'react-native';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { Overline } from '@/components/sheet';
import { Button, Card, ErrorText, Row, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import {
  cancelInvite,
  connections,
  createInvite,
  getAccess,
  inviteLink,
  myClients,
  myCoaches,
  prettyCode,
  removeCoach,
  stopCoaching,
  type CoachAccess,
  type Connection,
  type Kind,
  type Person,
} from '@/lib/coach';
import { formatDay } from '@/lib/dates';
import { registerForPush } from '@/lib/push';
import { contextLabel, fromMe, latestConversations, otherIn, unreadForMe, type CoachMessage } from '@/lib/messages';

const who = (p: { name: string | null; email: string | null }) => p.name || p.email || 'Someone';

const sharing = (c: Connection) =>
  c.seesYours && c.youSeeTheirs ? 'You see each other’s diaries' : c.seesYours ? 'Sees your diary' : 'You see their diary';

/** Opens the conversation with someone. */
export function openConversation(otherId: string, name: string) {
  router.push({ pathname: '/messages', params: { other: otherId, name } });
}

const INVITES: { label: string; mutual: boolean; kind: Kind; note: string }[] = [
  { label: 'A coach or PT (they see my diary)', mutual: false, kind: 'coach', note: 'see my food, training and weight' },
  { label: 'A friend or support group (we see each other’s)', mutual: true, kind: 'support', note: 'connect so we can see each other’s food and training' },
  { label: 'Someone to keep me accountable (they see mine)', mutual: false, kind: 'support', note: 'see my food and training, to keep me accountable' },
];

async function shareInvite(code: string, note: string) {
  const link = inviteLink(code);
  const message = `I’d like you to ${note} in aCcountable. Open this link to connect (it works once, for 7 days): ${link}\n\nInvite code: ${prettyCode(code)}`;
  try {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !('share' in navigator)) throw new Error('no share');
    await Share.share({ message });
  } catch {
    Alert.alert('Send this link', `${link}\n\nInvite code: ${prettyCode(code)}`);
  }
}

/** Profile: everyone you're connected with (coaches and supporters), invites, and inviting more. */
export function PeopleCard() {
  const c = useTheme();
  const [access, setAccess] = useState<CoachAccess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    getAccess()
      .then((a) => {
        setAccess(a);
        setError(null);
        myClients(true);
        myCoaches(true);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    load();
  }, []);

  function invite() {
    showMenu(
      INVITES.map((i) => ({
        label: i.label,
        onPress: async () => {
          setBusy(true);
          setError(null);
          try {
            const { code } = await createInvite({ mutual: i.mutual, kind: i.kind });
            registerForPush(true);
            await load();
            await shareInvite(code, i.note);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        },
      })),
      'Who are you inviting?',
    );
  }

  function remove(p: Connection) {
    const run = (fn: () => Promise<unknown>) => () => fn().then(load).catch(() => {});
    const options = [
      ...(p.seesYours ? [{ label: 'Stop sharing my diary', onPress: run(() => removeCoach(p.id)), destructive: true }] : []),
      ...(p.youSeeTheirs ? [{ label: 'Stop seeing their diary', onPress: run(() => stopCoaching(p.id)), destructive: true }] : []),
      ...(p.seesYours && p.youSeeTheirs
        ? [{ label: 'Disconnect completely', onPress: run(() => Promise.all([removeCoach(p.id), stopCoaching(p.id)])), destructive: true }]
        : []),
    ];
    showMenu(options, who(p));
  }

  const people = access ? connections(access) : [];

  return (
    <>
      <Overline>Your people</Overline>
      <Card style={{ gap: Spacing.md }}>
        <T variant="footnote">
          Coaches, friends and your support group: share your diary with them, see theirs, and message each other. Live and
          read-only, and you can remove anyone at any time.
        </T>
        {people.map((p) => (
          <View key={p.id} style={{ gap: 6 }}>
            <Row gap={Spacing.md} style={{ minHeight: 40 }}>
              <Icon name="person" size={20} color={p.kind === 'coach' ? c.training : c.good} />
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '600' }} numberOfLines={1}>
                  {who(p)}
                  <T variant="caption" color={p.kind === 'coach' ? c.training : c.good}>
                    {'  '}
                    {p.kind === 'coach' ? 'COACH' : 'SUPPORT'}
                  </T>
                </T>
                <T variant="footnote">
                  {sharing(p)} · since {formatDay(p.since.slice(0, 10))}
                </T>
              </View>
            </Row>
            <Row gap={Spacing.sm}>
              <Button title="Message" variant="secondary" size="S" onPress={() => openConversation(p.id, who(p))} style={{ flex: 1 }} />
              {p.youSeeTheirs ? (
                <Button
                  title="Their diary"
                  variant="secondary"
                  size="S"
                  onPress={() => router.push({ pathname: '/client', params: { id: p.id, name: who(p) } })}
                  style={{ flex: 1 }}
                />
              ) : null}
              <Button title="Remove" variant="ghost" size="S" onPress={() => remove(p)} />
            </Row>
          </View>
        ))}
        {access?.invites.map((i) => (
          <Row key={i.code} gap={Spacing.md} style={{ minHeight: 44 }}>
            <Icon name="clock" size={20} color={c.text3} />
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>{prettyCode(i.code)}</T>
              <T variant="footnote">Invite not used yet · until {formatDay(i.expiresAt.slice(0, 10))}</T>
            </View>
            <Button title="Share" variant="secondary" size="S" onPress={() => shareInvite(i.code, 'connect with me')} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel this invite"
              hitSlop={8}
              onPress={() => cancelInvite(i.code).then(load).catch(() => {})}>
              <Icon name="close" size={18} color={c.text3} />
            </Pressable>
          </Row>
        ))}
        <Button title="Invite someone" icon="＋" onPress={invite} loading={busy} />
        <ErrorText message={error} />
      </Card>
    </>
  );
}

/** Today: people whose diary you can see, with new messages from them. */
export function PeopleYouSeeCard() {
  const c = useTheme();
  const me = useAuth().session?.user.id ?? '';
  const [list, setList] = useState<Person[]>([]);
  const [unread, setUnread] = useState<Map<string, { count: number; latest: CoachMessage }>>(new Map());
  useFocusEffect(
    useCallback(() => {
      myClients().then(setList);
      if (me) unreadForMe(me).then(setUnread).catch(() => {});
    }, [me]),
  );
  if (list.length === 0) return null;
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      <View style={{ paddingTop: Spacing.sm }}>
        <Overline>People you keep an eye on</Overline>
      </View>
      {list.map((p, i) => {
        const n = unread.get(p.id)?.count ?? 0;
        return (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={`Open ${who(p)}’s diary${n ? `, ${n} new messages` : ''}`}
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
            <Icon name="person" size={20} color={p.kind === 'coach' ? c.training : c.accentText} />
            <View style={{ flex: 1 }}>
              <T style={{ fontWeight: '600' }} numberOfLines={1}>
                {who(p)}
              </T>
              <T variant="footnote" color={n ? c.accentText : undefined}>
                {n ? `${n} new message${n === 1 ? '' : 's'}` : 'Diary, training and weight'}
              </T>
            </View>
            <Icon name="chevron-right" size={18} color={c.text3} />
          </Pressable>
        );
      })}
    </Card>
  );
}

/** Today: your conversations, newest first, with unread counts. Hidden until someone has written. */
/** `show`: only conversations with something unread (top of Today), only the rest, or all. */
export function MessagesCard({ show = 'all' }: { show?: 'unread' | 'read' | 'all' }) {
  const c = useTheme();
  const me = useAuth().session?.user.id ?? '';
  const [latest, setLatest] = useState<CoachMessage[]>([]);
  const [unread, setUnread] = useState<Map<string, { count: number; latest: CoachMessage }>>(new Map());
  const [people, setPeople] = useState<Person[]>([]);
  useFocusEffect(
    useCallback(() => {
      if (!me) return;
      latestConversations(me).then(setLatest).catch(() => {});
      unreadForMe(me).then(setUnread).catch(() => {});
      Promise.all([myCoaches(), myClients()]).then(([a, b]) => setPeople([...a, ...b]));
    }, [me]),
  );
  const shown = latest.filter((m) => {
    const n = unread.get(otherIn(m, me))?.count ?? 0;
    return show === 'all' || (show === 'unread' ? n > 0 : n === 0);
  });
  if (shown.length === 0) return null;
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      <View style={{ paddingTop: Spacing.sm }}>
        <Overline>{show === 'unread' ? 'New messages' : 'Messages'}</Overline>
      </View>
      {shown.slice(0, 4).map((m, i) => {
        const other = otherIn(m, me);
        const person = people.find((p) => p.id === other);
        const name = person ? who(person) : 'Someone';
        const n = unread.get(other)?.count ?? 0;
        return (
          <Pressable
            key={other}
            accessibilityRole="button"
            accessibilityLabel={`Messages with ${name}${n ? `, ${n} unread` : ''}`}
            onPress={() => openConversation(other, name)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: Spacing.md,
              minHeight: 56,
              paddingVertical: Spacing.sm,
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: c.line,
              opacity: pressed ? 0.6 : 1,
            })}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: n ? c.accent : 'transparent' }} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: n ? '700' : '600' }} numberOfLines={1}>
                {name}
                {n ? ` · ${n} new` : ''}
              </T>
              {m.context ? (
                <T variant="caption" color={c.accentText} numberOfLines={1}>
                  {contextLabel(m.context, formatDay)}
                </T>
              ) : null}
              <T variant="footnote" numberOfLines={2}>
                {fromMe(m, me) ? 'You: ' : ''}
                {m.body}
              </T>
            </View>
            <Icon name="chevron-right" size={18} color={c.text3} />
          </Pressable>
        );
      })}
    </Card>
  );
}
