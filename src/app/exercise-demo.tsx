import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Overline } from '@/components/sheet';
import { Button, Card, ErrorText, Row, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAsync } from '@/hooks/use-async';
import { useTheme } from '@/hooks/use-theme';
import { clock } from '@/lib/workout-logic';
import { findDemos, youtubeSearchUrl, youtubeThumb, youtubeUrl, type DemoVideo } from '@/lib/workouts';

/** How to do an exercise: the best demonstration found on YouTube, and a few others. */
export default function ExerciseDemoScreen() {
  const c = useTheme();
  const { name } = useLocalSearchParams<{ name: string }>();
  const [refresh, setRefresh] = useState(0);
  const { data, error, loading } = useAsync(() => findDemos(name, refresh > 0), `demo:${name}:${refresh}`);
  const [pick, setPick] = useState(0);

  const open = (url: string) => Linking.openURL(url).catch(() => {});
  const videos = data ?? [];
  const main: DemoVideo | undefined = videos[pick] ?? videos[0];

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: `How to: ${name}` }} />
      {!data && !error ? (
        <Card style={{ alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xxl }}>
          <ActivityIndicator color={c.text2} />
          <T variant="footnote" style={{ textAlign: 'center' }}>
            Looking on YouTube for a clear demonstration of {name}…
          </T>
        </Card>
      ) : null}

      {error ? (
        <Card style={{ gap: Spacing.sm }}>
          <ErrorText message={error} />
          <Button title="Search YouTube instead" variant="secondary" onPress={() => open(youtubeSearchUrl(name))} />
        </Card>
      ) : null}

      {data && !videos.length ? (
        <Card style={{ gap: Spacing.sm }}>
          <T>No good video turned up for “{name}”.</T>
          <Button title="Search YouTube" variant="secondary" onPress={() => open(youtubeSearchUrl(name))} />
        </Card>
      ) : null}

      {main ? (
        <>
          <Pressable accessibilityRole="link" accessibilityLabel={`Watch ${main.title} on YouTube`} onPress={() => open(youtubeUrl(main.id))}>
            <Card style={{ padding: 0, overflow: 'hidden', gap: 0 }}>
              <View style={{ aspectRatio: 16 / 9, backgroundColor: c.raised }}>
                <Image source={{ uri: youtubeThumb(main.id) }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} />
                <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 68, height: 48, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ marginLeft: 4, width: 0, height: 0, borderTopWidth: 11, borderBottomWidth: 11, borderLeftWidth: 18, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#fff' }} />
                  </View>
                </View>
                {main.seconds ? (
                  <View style={{ position: 'absolute', right: 8, bottom: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.75)' }}>
                    <T variant="caption" color="#fff">
                      {clock(main.seconds)}
                    </T>
                  </View>
                ) : null}
              </View>
              <View style={{ padding: Spacing.md, gap: 2 }}>
                <T style={{ fontWeight: '600' }} numberOfLines={2}>
                  {main.title}
                </T>
                <T variant="footnote">{main.channel} · opens in YouTube</T>
              </View>
            </Card>
          </Pressable>

          {videos.length > 1 ? (
            <>
              <Overline>Other videos</Overline>
              {videos.map((v, i) =>
                v === main ? null : (
                  <Pressable key={v.id} accessibilityRole="button" accessibilityLabel={`Show ${v.title}`} onPress={() => setPick(i)}>
                    <Card style={{ padding: Spacing.sm }}>
                      <Row gap={Spacing.md}>
                        <Image source={{ uri: youtubeThumb(v.id) }} style={{ width: 112, aspectRatio: 16 / 9, borderRadius: 8, backgroundColor: c.raised }} contentFit="cover" />
                        <View style={{ flex: 1, gap: 2 }}>
                          <T variant="footnote" color={c.text} style={{ fontWeight: '600' }} numberOfLines={2}>
                            {v.title}
                          </T>
                          <T variant="caption" color={c.text2} numberOfLines={1}>
                            {v.channel}
                            {v.seconds ? ` · ${clock(v.seconds)}` : ''}
                          </T>
                        </View>
                      </Row>
                    </Card>
                  </Pressable>
                ),
              )}
            </>
          ) : null}

          <T variant="footnote" style={{ paddingHorizontal: 4 }}>
            Watch the form, start light, and stop if something hurts. If it’s new to you, it’s worth having a coach check it.
          </T>
          <Row gap={Spacing.sm}>
            <Button title="Search YouTube" variant="secondary" onPress={() => open(youtubeSearchUrl(name))} style={{ flex: 1 }} />
            <Button title="Look again" variant="ghost" onPress={() => setRefresh((n) => n + 1)} disabled={loading} style={{ flex: 1 }} />
          </Row>
        </>
      ) : null}
    </Screen>
  );
}
