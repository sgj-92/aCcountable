import { Archivo_700Bold, Archivo_800ExtraBold, useFonts } from '@expo-google-fonts/archivo';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import '@/lib/web-alert';
import { MenuHost } from '@/components/menu';
import { SheetClose } from '@/components/sheet';
import { UpdateBanner } from '@/components/update-banner';
import { AuthProvider, useAuth } from '@/hooks/use-auth';
import { ProfileProvider } from '@/hooks/use-profile';
import { AppThemeProvider, useTheme, useThemeMode } from '@/hooks/use-theme';
import { getAccess, takePendingInviteCode } from '@/lib/coach';
import { takePendingGroupCode } from '@/lib/groups';
import { syncCoachReminders } from '@/lib/coach-reminders';
import { registerForPush, useNotificationTaps } from '@/lib/push';
import { welcomeSeen } from '@/lib/setup';

SplashScreen.preventAutoHideAsync();

/** Sheets: page-sheet modal, ✕ on the left, centred title. */
const sheet = {
  presentation: 'modal',
  headerLeft: () => <SheetClose />,
  // In a wide browser window, a readable column rather than edge to edge.
  ...(Platform.OS === 'web' ? { contentStyle: { width: '100%', maxWidth: 720, alignSelf: 'center' as const } } : null),
} as const;

// A password-reset link that landed on another page of the website (the site's home, say).
if (
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  /(^|[#&])type=recovery(&|$)/.test(window.location.hash) &&
  !window.location.pathname.startsWith('/reset-password')
) {
  window.location.replace(`/reset-password${window.location.hash}`);
}

function RootNavigator() {
  const { session, initialising } = useAuth();
  // Numbers use Archivo. If the font fails to load the system font is used instead.
  const [fontsLoaded, fontError] = useFonts({ Archivo_700Bold, Archivo_800ExtraBold });
  const ready = !initialising && (fontsLoaded || !!fontError);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // Message notifications: ask once you're connected to someone; otherwise only refresh this
  // phone's registration if they're already allowed.
  const userId = session?.user.id;
  useNotificationTaps(ready && !!userId);
  // Signed in after opening a group invite link: carry on joining it.
  useEffect(() => {
    if (!ready || !userId) return;
    const signedUpWith = String(session?.user.user_metadata?.invite_code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const group = takePendingGroupCode().then((code) => {
      if (!code) return false;
      // Signing up with the code put them in the group already.
      if (code === signedUpWith) router.navigate('/community');
      else router.push({ pathname: '/group-join', params: { code } });
      return true;
    });
    // …or an invite from a coach or friend (signed in after confirming an email or a new password).
    const invite = takePendingInviteCode().then((code) => {
      if (code) router.push({ pathname: '/coach-join', params: { code } });
      return !!code;
    });
    // The welcome pop-up, once per account on this phone (not over joining something).
    Promise.all([group, invite, welcomeSeen(userId)]).then(([g, i, seen]) => {
      if (!g && !i && !seen) setTimeout(() => router.push('/welcome'), 900);
    });
  }, [ready, userId, session?.user.user_metadata?.invite_code]);
  useEffect(() => {
    if (!userId) return;
    getAccess()
      .then((a) => {
        registerForPush(a.coaches.length + a.clients.length > 0);
        // Check-in reminders for the people you coach, scheduled on this phone.
        syncCoachReminders(a.clients);
      })
      .catch(() => registerForPush(false));
  }, [userId]);

  if (!ready) return null;

  const signedIn = !!session;
  return (
    <Stack screenOptions={{ headerBackTitle: 'Back', headerShadowVisible: false, headerTitleAlign: 'center' }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="scan" options={{ ...sheet, title: 'Scan a meal' }} />
        <Stack.Screen name="food" options={{ ...sheet, title: 'Food' }} />
        <Stack.Screen name="scan-label" options={{ ...sheet, title: 'Scan a label' }} />
        <Stack.Screen name="training" options={{ ...sheet, title: 'Training session' }} />
        <Stack.Screen name="plan-item" options={{ ...sheet, title: 'Planned food' }} />
        <Stack.Screen name="weigh-in" options={{ ...sheet, title: 'Weight' }} />
        <Stack.Screen name="whoop-import" options={{ ...sheet, title: 'WHOOP history' }} />
        <Stack.Screen name="log-day" options={{ ...sheet, title: 'Log your day' }} />
        <Stack.Screen name="pantry" options={{ ...sheet, title: 'Pantry' }} />
        <Stack.Screen name="pantry-item" options={{ ...sheet, title: 'Pantry food' }} />
        <Stack.Screen name="pantry-save" options={{ ...sheet, title: 'Save to pantry' }} />
        <Stack.Screen name="day-types" options={{ ...sheet, title: 'Day types' }} />
        <Stack.Screen name="day-type" options={{ ...sheet, title: 'Day type' }} />
        <Stack.Screen name="program" options={{ ...sheet, title: 'Program' }} />
        <Stack.Screen name="training-plan" options={{ ...sheet, title: 'Training plan' }} />
        <Stack.Screen name="plan-session" options={{ ...sheet, title: 'Session' }} />
        <Stack.Screen name="ai-coach" options={{ ...sheet, title: 'Coach' }} />
        <Stack.Screen name="coach-chats" options={{ ...sheet, title: 'Chats with your coach' }} />
        {/* Training log. The workout itself can't be swiped away by accident mid-set (✕ keeps it going). */}
        <Stack.Screen name="workouts" options={{ ...sheet, title: 'Training log' }} />
        <Stack.Screen name="workout" options={{ ...sheet, title: 'Workout', gestureEnabled: false }} />
        <Stack.Screen name="workout-finish" options={{ ...sheet, title: 'Finish workout' }} />
        <Stack.Screen name="exercise-pick" options={{ ...sheet, title: 'Add exercises' }} />
        <Stack.Screen name="exercise" options={{ ...sheet, title: 'Exercise' }} />
        <Stack.Screen name="exercise-demo" options={{ ...sheet, title: 'How to' }} />
        <Stack.Screen name="meal-time" options={{ ...sheet, title: 'Meal' }} />
        <Stack.Screen name="invite" options={{ ...sheet, title: 'Invite someone' }} />
        <Stack.Screen name="share-day" options={{ ...sheet, title: 'Share your day' }} />
        <Stack.Screen name="group-foods" options={{ ...sheet, title: 'Group as one' }} />
        <Stack.Screen name="build-meal" options={{ ...sheet, title: 'Build a meal' }} />
        <Stack.Screen name="group-new" options={{ ...sheet, title: 'Start a group' }} />
        <Stack.Screen name="group" options={{ ...sheet, title: 'Group' }} />
        {/* A client's diary, as their coach sees it (read-only). */}
        <Stack.Screen name="enter-code" options={{ ...sheet, title: 'Enter a code' }} />
        <Stack.Screen name="journey-day" options={{ ...sheet, title: 'Day' }} />
        <Stack.Screen name="review-day" options={{ ...sheet, title: 'Comment' }} />
        <Stack.Screen name="checkin-reminder" options={{ ...sheet, title: 'Check-in reminder' }} />
        <Stack.Screen name="client-checklist" options={{ ...sheet, title: 'Expectations and checklist' }} />
        <Stack.Screen name="my-checklist" options={{ ...sheet, title: 'Tasks from a coach' }} />
        <Stack.Screen name="rename-person" options={{ ...sheet, title: 'Rename' }} />
        <Stack.Screen name="welcome" options={{ ...sheet, title: 'Welcome' }} />
        <Stack.Screen name="my-reminder" options={{ ...sheet, title: 'Check-in reminder' }} />
        <Stack.Screen name="week" options={{ title: '', headerBackTitle: 'Back', headerShadowVisible: false }} />
        <Stack.Screen name="client" options={{ title: 'Client', headerBackTitle: 'Back' }} />
        <Stack.Screen name="client-journey" options={{ title: 'Journey', headerBackTitle: 'Back' }} />
        <Stack.Screen name="messages" options={{ title: 'Messages', headerBackTitle: 'Back' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      {/* Password-reset emails land here (on the website), signed in or not. */}
      <Stack.Screen name="reset-password" options={{ headerShown: false }} />
      {/* Coach invite links open here, signed in or not. */}
      <Stack.Screen name="coach-join" options={{ headerShown: false }} />
      {/* Group invite links too: signed out, it leads to creating a login with the code. */}
      <Stack.Screen name="group-join" options={signedIn ? { ...sheet, title: 'Join a group' } : { headerShown: false }} />
    </Stack>
  );
}

/** Navigation chrome (headers, modal backgrounds) in the app's palette. */
function ThemedNavigation() {
  const { scheme } = useThemeMode();
  const c = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: c.accentText,
      background: c.bg,
      card: c.surface,
      text: c.text,
      border: c.line,
      notification: c.alert,
    },
  };
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <AuthProvider>
        <ProfileProvider>
          <RootNavigator />
          <MenuHost />
          <UpdateBanner />
        </ProfileProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppThemeProvider>
        <ThemedNavigation />
      </AppThemeProvider>
    </GestureHandlerRootView>
  );
}
