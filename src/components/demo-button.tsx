import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/** A small "?" beside an exercise: finds a video showing how it's done. */
export function DemoButton({ name, size = 24 }: { name: string; size?: number }) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`How to do ${name}: find a demonstration video`}
      hitSlop={10}
      onPress={() => router.push({ pathname: '/exercise-demo', params: { name } })}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.5,
        borderColor: c.accentLine,
        backgroundColor: pressed ? c.accentBg : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      })}>
      <Text maxFontSizeMultiplier={1.2} style={{ color: c.accentText, fontSize: size * 0.58, fontWeight: '700', marginTop: -1 }}>
        ?
      </Text>
    </Pressable>
  );
}
