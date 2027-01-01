import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { FOOTER_SPACE, Overline, SheetFooter } from '@/components/sheet';
import { Button, Card, Chip, ErrorText, Loading, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useAuth } from '@/hooks/use-auth';
import { useTheme } from '@/hooks/use-theme';
import { markSetup, loadSetup, setWelcomeSeen, type SetupStep } from '@/lib/setup';
import { setSimpleMode } from '@/lib/simple-mode';

const TOUR = [
  { icon: '☀️', title: 'Today', text: 'Log food and training against your targets, or check in simply. Tick off your coach’s checklist, then close the day.' },
  { icon: '🗓️', title: 'Plan', text: 'Plan meals, day types and your training plan ahead, so each day is ready to follow.' },
  { icon: '🛣️', title: 'Journey', text: 'Your road so far: rate each day, see weigh-ins, training and your coach’s comments, and reply.' },
  { icon: '🤝', title: 'Community', text: 'Your coach, friends and groups: share your diary, message each other and keep each other on track.' },
];

/** The welcome pop-up: the app in a minute, and a checklist of things to set up. */
export default function WelcomeScreen() {
  const c = useTheme();
  const me = useAuth().session?.user.id ?? '';
  const [version, setVersion] = useState(0);
  const { data, error } = useAsync(() => loadSetup(me), `setup:${me}:${version}`);
  // Seen once it's opened (closing it with ✕ or a swipe counts too); it stays in Profile.
  useEffect(() => {
    if (me) setWelcomeSeen(me);
  }, [me]);
  const reload = () => setVersion((v) => v + 1);

  const mine = data?.steps.filter((s) => !s.coach) ?? [];
  const coach = data?.steps.filter((s) => s.coach) ?? [];
  const done = data?.steps.filter((s) => s.done).length ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen padTop={false} padBottom={FOOTER_SPACE + Spacing.lg}>
        <T variant="title" style={{ paddingHorizontal: 4 }}>
          Welcome to aCcountable
        </T>
        <T style={{ paddingHorizontal: 4 }} color={c.text2}>
          Keep yourself, and the people helping you, accountable: what you eat, how you train and how each day went.
        </T>
        <Card style={{ gap: Spacing.md }}>
          {TOUR.map((t) => (
            <Row key={t.title} gap={Spacing.md} style={{ alignItems: 'flex-start' }}>
              <T style={{ fontSize: 22, lineHeight: 28 }}>{t.icon}</T>
              <View style={{ flex: 1, gap: 2 }}>
                <T style={{ fontWeight: '700' }}>{t.title}</T>
                <T variant="footnote">{t.text}</T>
              </View>
            </Row>
          ))}
        </Card>
        <Overline badge={data ? `${done} of ${data.steps.length} done` : undefined}>Get set up</Overline>
        {error ? <ErrorText message={error} /> : null}
        {!data ? (
          <Loading />
        ) : (
          <>
            <Card style={{ gap: Spacing.lg }}>
              {mine.map((s) => (
                <Step key={s.key} step={s} me={me} onChanged={reload} simple={data.simple} />
              ))}
            </Card>
            {coach.length ? (
              <>
                <Overline>For your clients</Overline>
                <Card style={{ gap: Spacing.lg }}>
                  {coach.map((s) => (
                    <Step key={s.key} step={s} me={me} onChanged={reload} simple={data.simple} />
                  ))}
                </Card>
              </>
            ) : null}
            <T variant="footnote" style={{ paddingHorizontal: 4 }}>
              Come back to this any time from Profile → Getting started.
            </T>
          </>
        )}
      </Screen>
      <SheetFooter>
        <Button title={data && done === data.steps.length ? 'All set' : 'Done for now'} size="L" onPress={() => router.back()} />
      </SheetFooter>
    </View>
  );
}

function Step({ step, me, onChanged, simple }: { step: SetupStep; me: string; onChanged: () => void; simple: boolean }) {
  const c = useTheme();
  const [busy, setBusy] = useState(false);
  const toggle = () => markSetup(me, step.key, !step.done).then(onChanged);
  const choose = async (on: boolean) => {
    setBusy(true);
    await setSimpleMode(me, on).catch(() => {});
    await markSetup(me, 'mode');
    setBusy(false);
    onChanged();
  };
  return (
    <Row gap={Spacing.md} style={{ alignItems: 'flex-start' }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: step.done }}
        accessibilityLabel={step.title}
        hitSlop={10}
        onPress={toggle}
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          borderWidth: 2,
          marginTop: 1,
          borderColor: step.done ? c.good : c.text3,
          backgroundColor: step.done ? c.good : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        {step.done ? <Icon name="check" size={15} color={c.onAccent} strokeWidth={3} /> : null}
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <T style={{ fontWeight: '700' }} color={step.done ? c.text2 : c.text}>
          {step.title}
        </T>
        <T variant="footnote">{step.body}</T>
        {step.key === 'mode' ? (
          <Row gap={Spacing.sm} style={{ marginTop: 4 }}>
            <Chip label="Simple" active={step.done && simple} onPress={() => choose(true)} disabled={busy} />
            <Chip label="Full" active={step.done && !simple} onPress={() => choose(false)} disabled={busy} />
          </Row>
        ) : null}
        {step.action ? (
          <Button
            title={step.action.label}
            variant="secondary"
            size="S"
            style={{ alignSelf: 'flex-start', marginTop: 4 }}
            onPress={() => {
              const { href, params } = step.action!;
              // Tabs replace the pop-up; sheets open over it.
              if (href === '/profile' || href === '/journey') {
                router.back();
                router.navigate(href as Href);
              } else router.push((params ? { pathname: href, params } : href) as Href);
            }}
          />
        ) : null}
      </View>
    </Row>
  );
}
