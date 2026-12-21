import { useEffect, useRef, useState } from 'react';
import { Keyboard, LayoutAnimation, Platform, type KeyboardEvent, type View } from 'react-native';

/**
 * How much of a view the keyboard covers (iOS), so a screen with a message box at the bottom can
 * pad by exactly that. Measured against the view's place on screen, so it's right in sheets too
 * (a fixed offset left a gap there). Android resizes the window for the keyboard itself: 0.
 */
export function useKeyboardInset() {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const animate = (e: KeyboardEvent) => {
      if (e.duration) LayoutAnimation.configureNext(LayoutAnimation.create(e.duration, LayoutAnimation.Types.keyboard, LayoutAnimation.Properties.opacity));
    };
    const change = Keyboard.addListener('keyboardWillChangeFrame', (e) => {
      const top = e.endCoordinates.screenY;
      ref.current?.measureInWindow((_x, y, _w, h) => {
        const next = Math.max(0, Math.round(y + h - top));
        animate(e);
        setInset(next);
      });
    });
    const hide = Keyboard.addListener('keyboardWillHide', (e) => {
      animate(e);
      setInset(0);
    });
    return () => {
      change.remove();
      hide.remove();
    };
  }, []);
  return { ref, inset };
}
