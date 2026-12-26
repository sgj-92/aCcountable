import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { DayField } from '@/components/day-field';
import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Button, Chip, ErrorText, Row, Screen, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { createInvite, getAccess, setShareFrom, shareBack, type Person } from '@/lib/coach';
import { useAsync } from '@/hooks/use-async';
import { useSimpleMode } from '@/lib/simple-mode';
import { addDays, formatDay, isValidISODate, today } from '@/lib/dates';
import { INVITES, shareInvite, WHO_NOTE } from '@/lib/invite-share';
import { registerForPush } from '@/lib/push';

/**
 * Invite someone (pick who, and from when they can see your diary), or, with `coachId`, change
 * from when someone already connected sees it.
 */
export default function InviteSheet() {
  const c = useTheme();
  const params = useLocalSearchParams<{ coachId?: string; name?: string; from?: string }>();
  const editing = params.coachId ?? null;
  const t = today();
  const [who, setWho] = useState<number | null>(editing ? null : 0);
  const [all, setAll] = useState(editing ? !params.from : false);
  const [from, setFrom] = useState(params.from && isValidISODate(params.from) ? params.from : t);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shared = all ? null : from;
  // People who already share with you (your clients) but don't see yours: share straight back.
  const { data: access } = useAsync(() => (editing ? Promise.resolve(null) : getAccess()), `invite-access:${editing ?? ''}`);
  const seeMe = new Set((access?.coaches ?? []).map((p) => p.id));
  const suggested: Person[] = (access?.clients ?? []).filter((p) => !seeMe.has(p.id));
  const coachOf = (access?.clients ?? []).some((p) => p.kind === 'coach');
  const [target, setTarget] = useState<Person | null>(null);
  const targetName = target ? target.name || target.email || 'them' : null;
  const mutual = !target && who != null && INVITES[who].mutual;
  // On the simple version you share check-ins (and training), not a food diary.
  const simple = useSimpleMode();
  const what = simple && !mutual ? 'check-ins and training' : 'food, training and weight';

  const presets: { label: string; date: string | null }[] = [
    { label: 'Today', date: t },
    { label: 'Last 7 days', date: addDays(t, -6) },
    { label: 'Last 4 weeks', date: addDays(t, -27) },
    { label: 'Everything', date: null },
  ];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        await setShareFrom(editing, shared);
      } else if (target) {
        await shareBack(target.id, shared);
        registerForPush(true);
      } else {
        const i = INVITES[who!];
        const { code } = await createInvite({ mutual: i.mutual, kind: i.kind, from: shared });
        registerForPush(true);
        await shareInvite(code, i.note);
      }
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: editing ? `What ${params.name || 'they'} see` : 'Invite someone' }} />
      {editing ? null : (
        <>
          {suggested.length ? (
            <>
              <Overline>{coachOf ? 'Share with someone you coach' : 'Share back'}</Overline>
              <View style={{ gap: Spacing.sm }}>
                {suggested.map((p) => {
                  const on = target?.id === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      onPress={() => {
                        setTarget(p);
                        setWho(null);
                      }}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: Spacing.md,
                        minHeight: 60,
                        paddingHorizontal: Spacing.lg,
                        borderRadius: Radius.md,
                        borderWidth: 2,
                        borderColor: on ? c.accentLine : 'transparent',
                        backgroundColor: pressed ? c.raised : c.surface,
                      })}>
                      <Icon name="person" size={20} color={c.accentText} />
                      <View style={{ flex: 1 }}>
                        <T style={{ fontWeight: '600' }} numberOfLines={1}>
                          {p.name || p.email || 'Someone'}
                        </T>
                        <T variant="footnote">{p.kind === 'coach' ? 'You coach them · no invite needed' : 'Shares with you · no invite needed'}</T>
                      </View>
                      {on ? <Icon name="check" size={18} color={c.accentText} strokeWidth={2.6} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}
          <Overline>{suggested.length ? 'Or invite someone new' : 'Who are you inviting?'}</Overline>
          <View style={{ gap: Spacing.sm }}>
            {INVITES.map((i, n) => (
              <Pressable
                key={i.label}
                accessibilityRole="radio"
                accessibilityState={{ checked: who === n }}
                onPress={() => {
                  setWho(n);
                  setTarget(null);
                }}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: Spacing.md,
                  minHeight: 60,
                  paddingHorizontal: Spacing.lg,
                  borderRadius: Radius.md,
                  borderWidth: 2,
                  borderColor: who === n ? c.accentLine : 'transparent',
                  backgroundColor: pressed ? c.raised : c.surface,
                })}>
                <Icon name="person" size={20} color={i.kind === 'coach' ? c.training : c.good} />
                <View style={{ flex: 1 }}>
                  <T style={{ fontWeight: '600' }}>{i.label}</T>
                  <T variant="footnote">{WHO_NOTE[n]}</T>
                </View>
                {who === n ? <Icon name="check" size={18} color={c.accentText} strokeWidth={2.6} /> : null}
              </Pressable>
            ))}
          </View>
        </>
      )}

      <Overline>{mutual ? 'Share diaries from' : 'Share my diary from'}</Overline>
      <Row gap={Spacing.sm} style={{ flexWrap: 'wrap' }}>
        {presets.map((p) => (
          <Chip
            key={p.label}
            label={p.label}
            active={p.date == null ? all : !all && from === p.date}
            onPress={() => {
              setAll(p.date == null);
              if (p.date) setFrom(p.date);
            }}
          />
        ))}
      </Row>
      {/* A later day too: they see nothing until then. */}
      {all ? null : <DayField label="From" value={from} onChange={setFrom} chips={false} max={addDays(t, 365)} />}
      <T variant="footnote">
        {all
          ? mutual
            ? 'You’ll see each other’s whole diaries, including everything already logged.'
            : `${targetName ? `${targetName} will` : 'They’ll'} see your whole diary, including everything already logged.`
          : from > t
            ? `${mutual ? 'You’ll see each other’s' : (targetName ? `${targetName} will see your` : 'They’ll see your')} ${what} from ${formatDay(from)} on. Until then nothing is shown. You can change this later.`
            : `${mutual ? 'You’ll see each other’s' : (targetName ? `${targetName} will see your` : 'They’ll see your')} ${what} from ${from === t ? 'today' : formatDay(from)} on. Nothing before it is shown. You can change this later.`}
        {target ? (simple ? ' They’ll get a notification, and another each day you check in.' : ' They’ll get a notification.') : ''}
      </T>

      <ErrorText message={error} />
      <Button
        title={editing ? 'Save' : targetName ? `Share with ${targetName}` : 'Create invite and send'}
        size="L"
        onPress={save}
        loading={busy}
        disabled={!editing && who == null && !target}
        style={{ marginTop: Spacing.md }}
      />
    </Screen>
  );
}
