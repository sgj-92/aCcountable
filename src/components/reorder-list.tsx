import * as Haptics from 'expo-haptics';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useTheme } from '@/hooks/use-theme';
import { moveKey } from '@/lib/food-groups';

/** Where item i sits from the top of the list, given each item's height. */
function topOf(heights: number[], i: number, gap: number) {
  'worklet';
  let y = 0;
  for (let j = 0; j < i; j++) y += (heights[j] ?? 0) + gap;
  return y;
}

/** The index the dragged item would land at, from where its middle is now. */
function targetIndex(heights: number[], from: number, dy: number, gap: number) {
  'worklet';
  const mid = topOf(heights, from, gap) + (heights[from] ?? 0) / 2 + dy;
  let to = from;
  for (let i = from + 1; i < heights.length; i++) {
    if (mid >= topOf(heights, i, gap) + (heights[i] ?? 0) / 2) to = i;
  }
  for (let i = from - 1; i >= 0; i--) {
    // (<=, so dragging right to the top or bottom always counts as passing the end item.)
    if (mid <= topOf(heights, i, gap) + (heights[i] ?? 0) / 2) to = i;
  }
  return to;
}

/** How far the dragged item moves to sit at its new index. */
function offsetTo(heights: number[], from: number, to: number, gap: number) {
  'worklet';
  return topOf(heights, to, gap) + (to > from ? (heights[to] ?? 0) - (heights[from] ?? 0) : 0) - topOf(heights, from, gap);
}

/**
 * A vertical list you can put in order by dragging each item's grip (hold it briefly, then drag).
 * The others slide out of the way; on release, onReorder gets the new order of keys.
 */
export function ReorderList({
  keys,
  gap,
  enabled,
  onReorder,
  renderItem,
}: {
  keys: string[];
  gap: number;
  enabled: boolean;
  onReorder: (keys: string[]) => void;
  /** Renders one item; put `grip` where it should be dragged from (null when not reordering). */
  renderItem: (key: string, grip: ReactNode) => ReactNode;
}) {
  const heights = useSharedValue<number[]>([]);
  const dragging = useSharedValue(-1);
  const target = useSharedValue(-1);
  const dy = useSharedValue(0);
  const order = keys.join('|');

  // A drop re-renders the list in its new order: only then put everything back in place,
  // so nothing jumps between the drop and the new order showing.
  const settled = useRef(order);
  useLayoutEffect(() => {
    if (settled.current === order) return;
    settled.current = order;
    dragging.set(-1);
    target.set(-1);
    dy.set(0);
  }, [order, dragging, target, dy]);

  const drop = (from: number, to: number) => {
    if (from === to) return;
    onReorder(moveKey(keys, from, to));
  };

  return (
    <View style={{ gap }}>
      {keys.map((key, i) => (
        <ReorderItem
          key={key}
          index={i}
          count={keys.length}
          gap={gap}
          enabled={enabled && keys.length > 1}
          heights={heights}
          dragging={dragging}
          target={target}
          dy={dy}
          onDrop={drop}
          render={(grip) => renderItem(key, grip)}
        />
      ))}
    </View>
  );
}

function ReorderItem({
  index,
  count,
  gap,
  enabled,
  heights,
  dragging,
  target,
  dy,
  onDrop,
  render,
}: {
  index: number;
  count: number;
  gap: number;
  enabled: boolean;
  heights: SharedValue<number[]>;
  dragging: SharedValue<number>;
  target: SharedValue<number>;
  dy: SharedValue<number>;
  onDrop: (from: number, to: number) => void;
  render: (grip: ReactNode) => ReactNode;
}) {
  const c = useTheme();
  const buzz = () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
  };

  const pan = usePanGesture({
    enabled,
    activateAfterLongPress: 150,
    onActivate: () => {
      'worklet';
      dragging.set(index);
      target.set(index);
      dy.set(0);
      scheduleOnRN(buzz);
    },
    onUpdate: (e) => {
      'worklet';
      const h = heights.get();
      const top = topOf(h, index, gap);
      const max = topOf(h, count - 1, gap) + (h[count - 1] ?? 0) - (h[index] ?? 0) - top;
      const y = Math.min(Math.max(e.translationY, -top), max);
      dy.set(y);
      const to = targetIndex(h, index, y, gap);
      if (to !== target.get()) {
        target.set(to);
        scheduleOnRN(buzz);
      }
    },
    onFinalize: () => {
      'worklet';
      if (dragging.get() !== index) return;
      const to = target.get();
      const done = (from: number, dest: number) => {
        'worklet';
        if (from === dest) {
          dragging.set(-1);
          target.set(-1);
        }
        scheduleOnRN(onDrop, from, dest);
      };
      dy.set(withTiming(offsetTo(heights.get(), index, to, gap), { duration: 160 }, () => done(index, to)));
    },
  });

  const style = useAnimatedStyle(() => {
    const d = dragging.get();
    if (d === index) {
      return { transform: [{ translateY: dy.get() }, { scale: 1.02 }], zIndex: 10, elevation: 6, opacity: 0.96 };
    }
    if (d < 0) return { transform: [{ translateY: 0 }, { scale: 1 }], zIndex: 0, elevation: 0, opacity: 1 };
    const t = target.get();
    const shift = (heights.get()[d] ?? 0) + gap;
    let y = 0;
    if (d < t && index > d && index <= t) y = -shift;
    else if (d > t && index >= t && index < d) y = shift;
    return { transform: [{ translateY: withTiming(y, { duration: 160 }) }, { scale: 1 }], zIndex: 0, elevation: 0, opacity: 1 };
  });

  const grip = enabled ? (
    <GestureDetector gesture={pan}>
      <View
        // Swallow taps on the grip so they don't also tick the row.
        onStartShouldSetResponder={() => true}
        accessible
        accessibilityLabel="Hold and drag to reorder"
        style={{ width: 32, height: 40, alignItems: 'center', justifyContent: 'center', marginRight: -6 }}>
        <View style={{ gap: 3 }}>
          {[0, 1, 2].map((n) => (
            <View key={n} style={{ width: 16, height: 2, borderRadius: 1, backgroundColor: c.text3 }} />
          ))}
        </View>
      </View>
    </GestureDetector>
  ) : null;

  return (
    <Animated.View
      style={style}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        heights.modify((arr) => {
          'worklet';
          arr[index] = h;
          arr.length = count;
          return arr;
        });
      }}>
      {render(grip)}
    </Animated.View>
  );
}
