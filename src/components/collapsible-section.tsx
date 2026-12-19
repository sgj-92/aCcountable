import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useReducer, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeIn, LinearTransition, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/icon';
import { Overline } from '@/components/sheet';
import { Card, T } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { motion } from '@/lib/motion';

// Which sections are open, remembered across launches. Shared by every
// section so one read covers the screen.
const KEY = 'collapsible-sections';
let open: Record<string, boolean> = {};
let loaded = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function load() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(KEY)
    .then((raw) => {
      if (raw) open = { ...JSON.parse(raw), ...open };
      notify();
    })
    .catch(() => {});
}

function setOpen(id: string, value: boolean) {
  open = { ...open, [id]: value };
  notify();
  AsyncStorage.setItem(KEY, JSON.stringify(open)).catch(() => {});
}

function useOpen(id: string, initial: boolean): boolean {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(rerender);
    load();
    return () => {
      listeners.delete(rerender);
    };
  }, []);
  return open[id] ?? initial;
}

/**
 * A card whose body folds away under its title. Closed, it shows a one-line
 * summary so you can see the settings without opening it.
 */
export function CollapsibleSection({
  id,
  title,
  icon,
  summary,
  initiallyOpen = false,
  children,
}: {
  /** Stable key for remembering whether it's open. */
  id: string;
  title: string;
  icon: IconName;
  summary?: string;
  initiallyOpen?: boolean;
  children: ReactNode;
}) {
  const c = useTheme();
  const isOpen = useOpen(id, initiallyOpen);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: withTiming(isOpen ? '90deg' : '0deg', { duration: 180 }) }] }));

  return (
    <Animated.View layout={motion(LinearTransition.duration(220))}>
      <Card style={{ gap: 0, paddingVertical: 0 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
          accessibilityLabel={title}
          accessibilityHint={isOpen ? 'Collapses this section' : 'Expands this section'}
          onPress={() => setOpen(id, !isOpen)}
          style={({ pressed }) => ({
            minHeight: 64,
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.md,
            paddingVertical: Spacing.md,
            opacity: pressed ? 0.7 : 1,
          })}>
          <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} size={18} color={c.text2} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <T style={{ fontWeight: '700', fontSize: 17 }}>{title}</T>
            {summary && !isOpen ? (
              <T variant="footnote" numberOfLines={1}>
                {summary}
              </T>
            ) : null}
          </View>
          <Animated.View style={chevron}>
            <Icon name="chevron-right" size={16} color={c.text3} strokeWidth={2.2} />
          </Animated.View>
        </Pressable>
        {isOpen ? (
          <Animated.View entering={motion(FadeIn.duration(200))} style={{ gap: Spacing.md, paddingBottom: Spacing.lg }}>
            {children}
          </Animated.View>
        ) : null}
      </Card>
    </Animated.View>
  );
}

/** A labelled group inside a section, with a rule above all but the first. */
export function SubSection({ title, first, children }: { title?: string; first?: boolean; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ gap: Spacing.md, ...(first ? {} : { borderTopWidth: 1, borderTopColor: c.line, paddingTop: Spacing.md }) }}>
      {title ? <Overline>{title}</Overline> : null}
      {children}
    </View>
  );
}
