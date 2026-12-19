import { Platform } from 'react-native';

/**
 * Reanimated's entering / exiting / layout animations, on iPhone and the web only. On Android they
 * left views invisible (still taking up their space) or drew stale copies over other cards, so
 * things just appear there instead.
 */
export function motion<T>(animation: T): T | undefined {
  return Platform.OS === 'android' ? undefined : animation;
}
