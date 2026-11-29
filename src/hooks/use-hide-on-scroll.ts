import {
  Easing,
  useAnimatedScrollHandler,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

/** How far to scroll one way before the bar reacts (points). */
const DOWN = 24;
const UP = 32;
/** After scrolling stops, the bar comes back after this long. */
const RETURN_AFTER = 1200;

/**
 * Hides a floating bar while scrolling down and brings it back on scrolling up, near the top,
 * or shortly after scrolling stops. Runs on the UI thread (no re-renders while scrolling), needs
 * a short run in one direction before reacting, and ignores the bounce past either end.
 *
 * Pass `onScroll` to an Animated.ScrollView (Screen's `animatedOnScroll`) and `hidden` (0 shown,
 * 1 hidden) to the bar.
 */
export function useHideOnScroll(): { hidden: SharedValue<number>; onScroll: ReturnType<typeof useAnimatedScrollHandler> } {
  const reduceMotion = useReducedMotion();
  const hidden = useSharedValue(0);
  const target = useSharedValue(0);
  const lastY = useSharedValue(0);
  const run = useSharedValue(0);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const to = (v: number, delay = 0) => {
        if (target.get() === v && delay === 0) return;
        target.set(v);
        const anim = reduceMotion ? v : withTiming(v, { duration: 220, easing: Easing.out(Easing.cubic) });
        hidden.set(delay ? withDelay(delay, anim) : anim);
      };
      const y = e.contentOffset.y;
      const end = Math.max(0, e.contentSize.height - e.layoutMeasurement.height);
      if (y <= 40) {
        lastY.set(y);
        run.set(0);
        to(0);
        return;
      }
      // The rubber-band past the bottom isn't the person scrolling up.
      if (y >= end) {
        lastY.set(y);
        return;
      }
      const dy = y - lastY.get();
      lastY.set(y);
      const sameWay = dy > 0 === run.get() > 0;
      const next = sameWay ? run.get() + dy : dy;
      run.set(next);
      if (next > DOWN) to(1);
      else if (next < -UP) to(0);
    },
    onBeginDrag: () => {
      // Scrolling again before a delayed return: stay hidden.
      if (target.get() === 0 && hidden.get() > 0.99) {
        target.set(1);
        hidden.set(1);
      }
      run.set(0);
    },
    onEndDrag: (e) => {
      // Let go without a fling: no momentum events follow, so schedule the return here.
      if (Math.abs(e.velocity?.y ?? 0) < 0.05 && target.get() === 1) {
        target.set(0);
        hidden.set(withDelay(RETURN_AFTER, reduceMotion ? 0 : withTiming(0, { duration: 220 })));
      }
    },
    onMomentumEnd: () => {
      if (target.get() === 1) {
        target.set(0);
        hidden.set(withDelay(RETURN_AFTER, reduceMotion ? 0 : withTiming(0, { duration: 220 })));
      }
    },
  });

  return { hidden, onScroll };
}
