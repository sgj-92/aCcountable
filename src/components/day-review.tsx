import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Button, Card, ErrorText, Field, Row, T } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { useDayChecklist } from '@/components/coach-checklist';
import { MET, myReviewOf, reviewsOfMyDay, sendDayReview, VERDICTS, type DayReview, type Met, type Verdict } from '@/lib/coach';
import { formatDay } from '@/lib/dates';

const ORDER: Verdict[] = ['great', 'good', 'mixed', 'off'];

function useVerdictColour() {
  const c = useTheme();
  return (v: Verdict) =>
    v === 'great' || v === 'good' ? { fg: c.good, bg: c.goodBg } : v === 'mixed' ? { fg: c.warn, bg: c.warnBg } : { fg: c.alert, bg: c.alertBg };
}

function VerdictPill({ verdict }: { verdict: Verdict }) {
  const colour = useVerdictColour()(verdict);
  return (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill, backgroundColor: colour.bg }}>
      <T variant="caption" color={colour.fg} style={{ fontWeight: '700' }}>
        {VERDICTS[verdict]}
      </T>
    </View>
  );
}

const MET_ORDER: Met[] = ['yes', 'partly', 'no'];
const MET_SHORT: Record<Met, string> = { yes: 'Yes', partly: 'Partly', no: 'No' };

function useMetColour() {
  const c = useTheme();
  return (m: Met) => (m === 'yes' ? { fg: c.good, bg: c.goodBg } : m === 'partly' ? { fg: c.warn, bg: c.warnBg } : { fg: c.alert, bg: c.alertBg });
}

export function MetPill({ met }: { met: Met }) {
  const colour = useMetColour()(met);
  return (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.pill, backgroundColor: colour.bg }}>
      <T variant="caption" color={colour.fg} style={{ fontWeight: '700' }}>
        {met === 'yes' ? '✓ ' : ''}
        {MET[met]}
      </T>
    </View>
  );
}

/**
 * Coach's view of someone's day: review it with a verdict, a comment, or both, which notifies
 * them. Reviewing again replaces the earlier review. `startEditing`: open the form straight away.
 */
export function ReviewDayCard({
  clientId,
  clientName,
  date,
  startEditing = false,
}: {
  clientId: string;
  clientName: string;
  date: string;
  startEditing?: boolean;
}) {
  const c = useTheme();
  const colourOf = useVerdictColour();
  const metColour = useMetColour();
  const { session } = useAuth();
  const me = session?.user.id ?? '';
  const [review, setReview] = useState<DayReview | null | undefined>(undefined);
  const [editing, setEditing] = useState(startEditing);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [comment, setComment] = useState('');
  const [met, setMet] = useState<Met | null>(null);
  // Their checklists for the day, so you can see what they ticked before saying if they met them.
  const checklist = useDayChecklist(clientId, date);
  const dayItems = checklist.items.filter((d) => d.item.cadence !== 'weekly');
  const hasExpectations = checklist.lists.some((l) => l.expectations || l.items.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState(false);

  useEffect(() => {
    // Keyed by client and day where it's used, so each day starts afresh.
    let live = true;
    if (!me) return;
    myReviewOf(me, clientId, date).then(
      (r) => {
        if (!live) return;
        setReview(r);
        setVerdict(r?.verdict ?? null);
        setComment(r?.comment ?? '');
        setMet(r?.met ?? null);
      },
      () => live && setReview(null),
    );
    return () => {
      live = false;
    };
  }, [me, clientId, date]);

  const canSend = !!verdict || !!comment.trim() || !!met;
  async function send() {
    if (!canSend) return;
    setBusy(true);
    setError(null);
    try {
      const r = await sendDayReview(clientId, date, verdict, comment, met);
      setReview(r);
      setEditing(false);
      setJustSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (review === undefined) return null;

  // Reviewed: what you sent, and a way to change it.
  if (review && !editing) {
    return (
      <Card style={{ gap: Spacing.sm }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Overline>Your review</Overline>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setEditing(true)}>
            <T variant="footnote" color={c.accentText} style={{ fontWeight: '600' }}>
              Change
            </T>
          </Pressable>
        </Row>
        <Row gap={6} style={{ flexWrap: 'wrap' }}>
          {review.verdict ? <VerdictPill verdict={review.verdict} /> : null}
          {review.met ? <MetPill met={review.met} /> : null}
        </Row>
        {review.comment ? <T>{review.comment}</T> : null}
        <Row gap={6}>
          <Icon name="check" size={14} color={c.good} strokeWidth={2.6} />
          <T variant="footnote">{justSent ? `Sent. ${clientName} has been notified.` : `Sent to ${clientName}.`}</T>
        </Row>
      </Card>
    );
  }

  return (
    <Card style={{ gap: Spacing.md }}>
      <Overline>{review ? 'Change your review' : 'Review this day'}</Overline>
      <T variant="footnote">
        {hasExpectations ? 'Pick a verdict, say whether they met expectations, write a comment, or any of these.' : 'Pick a verdict, write a comment, or both.'} {clientName} gets a notification and sees it on {formatDay(date)} in their diary and on their Journey.
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm }}>
        {ORDER.map((v) => {
          const on = verdict === v;
          const colour = colourOf(v);
          return (
            <Pressable
              key={v}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => setVerdict(on ? null : v)}
              style={({ pressed }) => ({
                flexGrow: 1,
                flexBasis: '45%',
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: Radius.md,
                borderWidth: 2,
                borderColor: on ? colour.fg : 'transparent',
                backgroundColor: on ? colour.bg : pressed ? c.pressed : c.raised,
              })}>
              <T style={{ fontWeight: '600' }} color={on ? colour.fg : c.text}>
                {VERDICTS[v]}
              </T>
            </Pressable>
          );
        })}
      </View>
      {hasExpectations ? (
        <View style={{ gap: Spacing.sm }}>
          <T style={{ fontWeight: '600' }}>Did {clientName} meet the day’s expectations?</T>
          {dayItems.length ? (
            <View style={{ gap: 2 }}>
              {dayItems.map((d) => (
                <Row key={d.ref} gap={8}>
                  <T color={d.done ? c.good : c.text3} style={{ width: 18, textAlign: 'center', fontWeight: '800' }}>
                    {d.done ? '✓' : '○'}
                  </T>
                  <T variant="footnote" color={d.done ? c.text : c.text2} style={{ flexShrink: 1 }}>
                    {d.item.title}
                    {d.list.endsWith(':client') ? ' (in person)' : ''}
                  </T>
                </Row>
              ))}
            </View>
          ) : null}
          <Row gap={Spacing.sm}>
            {MET_ORDER.map((m) => {
              const on = met === m;
              const colour = metColour(m);
              return (
                <Pressable
                  key={m}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={MET[m]}
                  onPress={() => setMet(on ? null : m)}
                  style={({ pressed }) => ({
                    flex: 1,
                    minHeight: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: Radius.md,
                    borderWidth: 2,
                    borderColor: on ? colour.fg : 'transparent',
                    backgroundColor: on ? colour.bg : pressed ? c.pressed : c.raised,
                  })}>
                  <T style={{ fontWeight: '600' }} color={on ? colour.fg : c.text}>
                    {MET_SHORT[m]}
                  </T>
                </Pressable>
              );
            })}
          </Row>
        </View>
      ) : null}
      <Field
        label={verdict || met ? 'Comment (optional)' : 'Comment'}
        value={comment}
        onChangeText={setComment}
        multiline
        maxLength={1000}
        placeholder="What went well, what to change tomorrow…"
        style={{ minHeight: 84, textAlignVertical: 'top' }}
      />
      <ErrorText message={error} />
      <Row gap={Spacing.sm}>
        {review ? (
          <Button
            title="Cancel"
            variant="secondary"
            onPress={() => {
              setEditing(false);
              setVerdict(review.verdict);
              setComment(review.comment ?? '');
              setMet(review.met);
            }}
            style={{ flex: 1 }}
          />
        ) : null}
        <Button
          title={review ? 'Update' : verdict ? 'Send review' : comment.trim() || !met ? 'Send comment' : 'Send'}
          onPress={send}
          loading={busy}
          disabled={!canSend}
          style={{ flex: review ? 1 : undefined }}
        />
      </Row>
    </Card>
  );
}

/** Your diary: what your coaches said about this day, with a way to reply. */
export function CoachReviews({ date }: { date: string }) {
  const c = useTheme();
  const { session } = useAuth();
  const me = session?.user.id ?? '';
  const [reviews, setReviews] = useState<DayReview[]>([]);

  useEffect(() => {
    let live = true;
    if (!me) return;
    reviewsOfMyDay(me, date).then(
      (r) => live && setReviews(r),
      () => live && setReviews([]),
    );
    return () => {
      live = false;
    };
  }, [me, date]);

  if (reviews.length === 0) return null;
  return (
    <>
      {reviews.map((r) => {
        const who = r.coach_name || 'Your coach';
        return (
          <Card key={r.id} style={{ gap: Spacing.sm }}>
            <Row gap={Spacing.sm}>
              <Icon name="person" size={18} color={c.training} />
              <T style={{ fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
                {r.verdict ? `${who} reviewed this day` : r.comment ? `${who} commented` : `${who} checked this day`}
              </T>
            </Row>
            <Row gap={6} style={{ flexWrap: 'wrap' }}>
              {r.verdict ? <VerdictPill verdict={r.verdict} /> : null}
              {r.met ? <MetPill met={r.met} /> : null}
            </Row>
            {r.comment ? <T>{r.comment}</T> : null}
            <Button
              title="Reply"
              variant="secondary"
              size="S"
              icon="💬"
              style={{ alignSelf: 'flex-start' }}
              onPress={() =>
                router.push({
                  pathname: '/messages',
                  params: {
                    other: r.coach_id,
                    name: who,
                    ctx: JSON.stringify({ type: 'day', date, label: formatDay(date) }),
                    about: me,
                  },
                })
              }
            />
          </Card>
        );
      })}
    </>
  );
}
