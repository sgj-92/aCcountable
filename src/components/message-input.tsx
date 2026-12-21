import { useState, type Ref } from 'react';
import { TextInput } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

const MIN = 44;

/**
 * A chat message box that grows with what you type (up to `maxHeight`) and shrinks back once
 * it's cleared. On iOS a multiline box otherwise kept the height of the last long message.
 */
export function MessageInput({
  ref,
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  maxLength,
  maxHeight = 140,
}: {
  ref?: Ref<React.ComponentRef<typeof TextInput>>;
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  accessibilityLabel: string;
  maxLength: number;
  maxHeight?: number;
}) {
  const c = useTheme();
  const [height, setHeight] = useState(MIN);
  const shown = value ? height : MIN;
  return (
    <TextInput
      ref={ref}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={c.text3}
      selectionColor={c.accentLine}
      multiline
      maxLength={maxLength}
      accessibilityLabel={accessibilityLabel}
      onContentSizeChange={(e) => setHeight(Math.min(maxHeight, Math.max(MIN, Math.ceil(e.nativeEvent.contentSize.height) + 22)))}
      style={{
        flex: 1,
        height: shown,
        borderRadius: 22,
        backgroundColor: c.raised,
        color: c.text,
        paddingHorizontal: 16,
        paddingTop: 11,
        paddingBottom: 11,
        fontSize: 16,
        lineHeight: 21,
      }}
    />
  );
}
