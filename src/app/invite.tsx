import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { DayField } from '@/components/day-field';
import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Button, Chip, ErrorText, Row, Screen, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { createInvite, setShareFrom } from '@/lib/coach';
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
  const mutual = who != null && INVITES[who].mutual;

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
          <Overline>Who are you inviting?</Overline>
          <View style={{ gap: Spacing.sm }}>
            {INVITES.map((i, n) => (
              <Pressable
                key={i.label}
                accessibilityRole="radio"
                accessibilityState={{ checked: who === n }}
                onPress={() => setWho(n)}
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
            : 'They’ll see your whole diary, including everything already logged.'
          : from > t
            ? `${mutual ? 'You’ll see each other’s' : 'They’ll see your'} food, training and weight from ${formatDay(from)} on. Until then nothing is shown. You can change this later.`
            : `${mutual ? 'You’ll see each other’s' : 'They’ll see your'} food, training and weight from ${from === t ? 'today' : formatDay(from)} on. Nothing before it is shown. You can change this later.`}
      </T>

      <ErrorText message={error} />
      <Button
        title={editing ? 'Save' : 'Create invite and send'}
        size="L"
        onPress={save}
        loading={busy}
        disabled={!editing && who == null}
        style={{ marginTop: Spacing.md }}
      />
    </Screen>
  );
}
