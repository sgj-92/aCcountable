import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { showMenu } from '@/components/menu';
import { PressableScale } from '@/components/pressable-scale';
import { ErrorText, Loading, Screen, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { chatWhen } from '@/lib/dates';
import { archiveCoachThread, deleteCoachThread, listCoachThreads, type CoachThread } from '@/lib/training-plan';

/** Your conversations with the coach: open one, start a new one, archive or delete. */
export default function CoachChatsScreen() {
  const c = useTheme();
  const [threads, setThreads] = useState<CoachThread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(() => {
    listCoachThreads().then(setThreads, (e) => {
      setThreads((t) => t ?? []);
      setError(e instanceof Error ? e.message : String(e));
    });
  }, []);
  useFocusEffect(load);

  const open = (params: { thread: string } | { new: string }) => router.dismissTo({ pathname: '/ai-coach', params });
  const act = (p: Promise<void>) => p.then(load, (e) => setError(e instanceof Error ? e.message : String(e)));
  const confirmDelete = (t: CoachThread) =>
    Alert.alert(`Delete “${t.title}”?`, 'Its messages go for good. Your plan stays as it is.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => act(deleteCoachThread(t.id)) },
    ]);
  const menu = (t: CoachThread) =>
    showMenu(
      [
        t.archived_at
          ? { label: 'Move back to chats', onPress: () => act(archiveCoachThread(t.id, false)) }
          : { label: 'Archive', onPress: () => act(archiveCoachThread(t.id)) },
        { label: 'Delete', destructive: true, onPress: () => confirmDelete(t) },
      ],
      t.title,
    );

  const active = (threads ?? []).filter((t) => !t.archived_at);
  const archived = (threads ?? []).filter((t) => t.archived_at);

  const row = (t: CoachThread) => (
    <Pressable
      key={t.id}
      accessibilityRole="button"
      accessibilityLabel={`${t.title}, ${chatWhen(t.updated_at)}`}
      accessibilityHint="Opens the chat. Long-press to archive or delete."
      onPress={() => open({ thread: t.id })}
      onLongPress={() => menu(t)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        minHeight: 60,
        paddingLeft: Spacing.lg,
        paddingRight: Spacing.sm,
        borderRadius: 16,
        backgroundColor: pressed ? c.pressed : c.surface,
      })}>
      <View style={{ flexShrink: 1, flexGrow: 1, gap: 2, paddingVertical: 10 }}>
        <T numberOfLines={1} style={{ fontWeight: '600' }}>
          {t.title}
        </T>
        <T variant="footnote" color={c.text3}>
          {chatWhen(t.updated_at)}
        </T>
      </View>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`More for ${t.title}`}
        onPress={() => menu(t)}
        hitSlop={6}
        style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="more" size={18} color={c.text2} strokeWidth={2.2} />
      </PressableScale>
    </Pressable>
  );

  return (
    <Screen>
      <PressableScale
        accessibilityRole="button"
        onPress={() => open({ new: String(Date.now()) })}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: Spacing.md,
          padding: Spacing.lg,
          borderRadius: 16,
          backgroundColor: c.accentBg,
        }}>
        <Icon name="plus" size={18} color={c.accentText} strokeWidth={2.6} />
        <T color={c.accentText} style={{ fontWeight: '700' }}>
          New chat
        </T>
      </PressableScale>
      <ErrorText message={error} />
      {!threads ? (
        <Loading />
      ) : (
        <View style={{ gap: Spacing.sm }}>
          {active.length ? active.map(row) : <T variant="footnote" style={{ paddingHorizontal: 4 }}>{archived.length ? 'No open chats. Start one above, or open an archived one.' : 'No chats yet. Start one above.'}</T>}
          {archived.length ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showArchived }}
                onPress={() => setShowArchived((v) => !v)}
                hitSlop={6}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: Spacing.lg, paddingHorizontal: 4 }}>
                <T variant="footnote" style={{ fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' }}>
                  Archived · {archived.length}
                </T>
                <View style={{ transform: [{ rotate: showArchived ? '90deg' : '0deg' }] }}>
                  <Icon name="chevron-right" size={14} color={c.text2} strokeWidth={2.4} />
                </View>
              </Pressable>
              {showArchived ? archived.map(row) : null}
            </>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
