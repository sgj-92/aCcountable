import { NativeTabs } from 'expo-router/native-tabs';

import { useTheme, useThemeMode } from '@/hooks/use-theme';
import { useSimpleMode } from '@/lib/simple-mode';

export default function TabsLayout() {
  const c = useTheme();
  const { scheme } = useThemeMode();
  // The simple version has no plan to look at.
  const simple = useSimpleMode();
  return (
    <NativeTabs
      backgroundColor={c.surface}
      // Before iOS 26 the bar went fully transparent over content; keep its background.
      disableTransparentOnScrollEdge
      blurEffect={scheme === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
      tintColor={c.accentText}
      iconColor={{ default: c.text2, selected: c.accentText }}
      labelStyle={{ default: { color: c.text2 }, selected: { color: c.accentText } }}
      // Android shows only the selected tab's name with five tabs unless told otherwise.
      labelVisibilityMode="labeled"
      indicatorColor={c.accentBg}
      rippleColor={c.pressed}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'c.circle', selected: 'c.circle.fill' }} md="data_usage" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="plan" hidden={simple}>
        <NativeTabs.Trigger.Label>Plan</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="list.bullet.clipboard" md="checklist" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="journey">
        <NativeTabs.Trigger.Label>Journey</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'map', selected: 'map.fill' }} md="route" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="community">
        <NativeTabs.Trigger.Label>Community</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'person.2', selected: 'person.2.fill' }} md="group" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="person" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
