import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { PeopleCard } from '@/components/coach-card';
import { Avatar, MemberCard } from '@/components/member-card';
import { Overline } from '@/components/sheet';
import { TabHeader } from '@/components/tab-header';
import { Button, Card, Chip, ErrorText, fmt, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDay, formatLongDay, today } from '@/lib/dates';
import { displayName, groupFeed, groupSummary, signedKg, type FeedEvent } from '@/lib/group-logic';
import { cheer, listGroups, loadBoard, pickGroup, PICKED_GROUP, type Board, type BoardMember } from '@/lib/groups';
import { askForSteps, healthEnabled, healthName } from '@/lib/health-sync';

/**
 * Your accountability group: everyone's day side by side (food, training, steps, weight),
 * high fives, and the week's check-ins.
 */
export default function CommunityScreen() {
  const c = useTheme();
  const params = useLocalSearchParams<{ date?: string; group?: string }>();
  const [date, setDate] = useState(params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today());
  const [picked, setPicked] = useState<string | null>(params.group ?? null);
  // A high five shows at once; the board catches up when it reloads.
  const [cheered, setCheered] = useState<Record<string, boolean>>({});
  const { data, error, refreshing, refresh, reload } = useAsync(async () => {
    const groups = await listGroups();
    const stored = picked ?? (await AsyncStorage.getItem(PICKED_GROUP).catch(() => null));
    const group = groups.find((g) => g.id === stored) ?? groups[0] ?? null;
    const board = group ? await loadBoard(group.id, date) : null;
    const linked = await healthEnabled();
    return { groups, group, board, linked };
  }, `community:${picked ?? ''}:${date}`);
  const isToday = date === today();

  // In a group with Health linked: make sure steps are being read (asks once, then saves them).
  const inGroup = !!data?.group;
  useEffect(() => {
    if (inGroup) askForSteps().catch(() => {});
  }, [inGroup]);

  const go = (d: string) => {
    setDate(d);
    setCheered({});
  };
  const pick = (id: string) => {
    setPicked(id);
    setCheered({});
    pickGroup(id);
  };

  const header = (
    <TabHeader
      sub={data?.group ? `${data.group.name} · ${formatLongDay(date)}` : 'Community'}
      title={isToday ? 'Today' : formatDay(date)}
      onPrev={data?.group ? () => go(addDays(date, -1)) : undefined}
      onNext={data?.group ? () => !isToday && go(addDays(date, 1)) : undefined}
      nextDim={isToday}
      back={isToday ? null : { label: 'Back to today', onPress: () => go(today()) }}
    />
  );

  if (!data) {
    return (
      <Screen>
        {header}
        {error ? (
          <>
            <ErrorText message={error} />
            <Button title="Try again" variant="secondary" onPress={reload} style={{ alignSelf: 'flex-start' }} />
          </>
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }

  if (!data.group || !data.board) {
    return (
      <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
        {header}
        <Card hero style={{ gap: Spacing.md }}>
          <T variant="title">Keep each other accountable</T>
          <T variant="footnote">
            Start a group for the people on the same journey as you, or join one with its code. Everyone in a group
            sees each other’s food, training, steps and weigh-ins, and can high-five a good day.
          </T>
          <Button title="Start a group" onPress={() => router.push('/group-new')} />
          <Button title="Join with a code" variant="secondary" onPress={() => router.push('/group-join')} />
        </Card>
        {/* Coaches and your support group, as on Profile. */}
        <PeopleCard id="community-people" />
      </Screen>
    );
  }

  const board = data.board;
  const group = data.group;
  const members = board.members.map((m) =>
    m.id in cheered && cheered[m.id] !== m.cheers.mine
      ? { ...m, cheers: { mine: cheered[m.id], count: m.cheers.count + (cheered[m.id] ? 1 : -1) } }
      : m,
  );
  const summary = groupSummary(board);
  const feed = groupFeed(board);
  const me = members.find((m) => m.you);
  const myStepsMissing = !!me && me.steps.length === 0;

  const toggleCheer = (m: BoardMember) => {
    const on = !(cheered[m.id] ?? m.cheers.mine);
    setCheered((x) => ({ ...x, [m.id]: on }));
    cheer(group.id, m.id, date, on).catch(() => setCheered((x) => ({ ...x, [m.id]: !on })));
  };
  const open = (m: BoardMember) =>
    router.push({ pathname: '/client', params: { id: m.id, name: displayName(m) === 'You' ? 'You' : displayName(m), date, group: group.id } });

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {header}

      {data.groups.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginHorizontal: -Spacing.lg }}>
          <View style={{ width: Spacing.lg - 8 }} />
          {data.groups.map((g) => (
            <Chip key={g.id} label={g.name} active={g.id === group.id} onPress={() => pick(g.id)} />
          ))}
          <View style={{ width: Spacing.lg - 8 }} />
        </ScrollView>
      ) : null}

      <Card hero style={{ gap: Spacing.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={0}>
            {members.slice(0, 6).map((m, i) => (
              <View key={m.id} style={{ borderRadius: 18, borderWidth: 2, borderColor: c.surface, marginLeft: i ? -8 : 0 }}>
                <Avatar id={m.id} name={m.you ? m.name || 'You' : m.name} size={32} />
              </View>
            ))}
            {members.length > 6 ? (
              <T variant="footnote" style={{ marginLeft: 12 }}>
                +{members.length - 6}
              </T>
            ) : null}
          </Row>
          <Button
            title="Group"
            variant="secondary"
            size="S"
            onPress={() => router.push({ pathname: '/group', params: { id: group.id } })}
            style={{ alignSelf: 'center' }}
          />
        </Row>
        <Row gap={Spacing.sm}>
          <Stat label="Logged" value={`${summary.logged}/${summary.sharing}`} color={c.accentText} />
          <Stat label="Trained" value={`${summary.trained}/${summary.sharing}`} color={c.training} />
          <Stat label="Steps" value={summary.steps ? compact(summary.steps) : '—'} color={c.good} />
        </Row>
        {members.length === 1 ? (
          <T variant="footnote">
            It’s just you so far. Tap Group to share the code with the people you want in it.
          </T>
        ) : null}
      </Card>

      {myStepsMissing && isToday ? (
        <T variant="footnote" style={{ paddingHorizontal: 4 }}>
          {healthName
            ? data.linked
              ? `Your steps show here once ${healthName} has some for today.`
              : `Link ${healthName} in Profile to share your steps with the group.`
            : 'Steps come from Apple Health or Health Connect, on the phone app.'}
        </T>
      ) : null}

      {members.map((m) => (
        <MemberCard key={m.id} m={m} date={date} onOpen={() => open(m)} onCheer={m.you ? undefined : () => toggleCheer(m)} />
      ))}

      {feed.length ? (
        <Card style={{ gap: Spacing.md }}>
          <Overline>The week’s check-ins</Overline>
          {feed.map((e, i) => (
            <FeedRow key={i} e={e} board={board} />
          ))}
        </Card>
      ) : null}

      {/* Coaches and your support group, as on Profile. */}
      <PeopleCard id="community-people" />
    </Screen>
  );
}

const compact = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : fmt(n));

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  const c = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.raised, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, gap: 2 }}>
      <T style={{ fontSize: 20, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] }} color={color}>
        {value}
      </T>
      <T variant="footnote">{label}</T>
    </View>
  );
}

function FeedRow({ e, board }: { e: FeedEvent; board: Board }) {
  const m = board.members.find((x) => x.id === e.memberId);
  if (!m) return null;
  const who = displayName(m);
  const text =
    e.kind === 'training'
      ? `${who} · ${e.title} ${e.minutes}′`
      : e.kind === 'weigh-in'
        ? `${who} weighed in · ${e.kg.toFixed(1)} kg${e.change != null ? ` (${signedKg(e.change)})` : ''}`
        : `${who} closed the day`;
  return (
    <Row gap={Spacing.md}>
      <Avatar id={m.id} name={m.you ? m.name || 'You' : m.name} size={28} />
      <T style={{ flex: 1, fontSize: 15 }} numberOfLines={2}>
        {text}
      </T>
      <T variant="footnote">{e.date === today() ? 'Today' : e.date === addDays(today(), -1) ? 'Yesterday' : formatDay(e.date)}</T>
    </Row>
  );
}
