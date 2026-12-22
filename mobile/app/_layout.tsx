import { useEffect } from 'react';
import { AppState } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts } from 'expo-font';
import { NotoSerifJP_700Bold } from '@expo-google-fonts/noto-serif-jp/700Bold';
import { getDatabase } from '@/data/database';
import { restoreLocalPaths } from '@/services/library/restoreLocalPaths';
import { reconcileDownloads } from '@/services/downloads/reconcileDownloads';
import { useAppStore } from '@/state/appStore';
import { useYomuTheme } from '@/theme/theme';

export default function RootLayout() {
  const [loaded] = useFonts({
    DMSans_500Medium: require('../assets/fonts/DMSans_500Medium.ttf'),
    DMSans_600SemiBold: require('../assets/fonts/DMSans_600SemiBold.ttf'),
    DMSans_700Bold: require('../assets/fonts/DMSans_700Bold.ttf'),
    NotoSerifJP_700Bold,
  });
  const hydrate = useAppStore((state) => state.hydrate);
  const hydrated = useAppStore((state) => state.hydrated);
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const { dark, colors } = useYomuTheme();

  useEffect(() => {
    const reconcile = async () => {
      await getDatabase();
      await restoreLocalPaths();
      await hydrate();
      try {
        const result = await reconcileDownloads();
        if (result.libraryChanged) refreshLibrary();
      } catch {
        // Download errors remain visible in the Downloads tab.
      }
    };
    void reconcile();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reconcile();
    });
    return () => subscription.remove();
  }, [hydrate, refreshLibrary]);

  if (!loaded || !hydrated) return null;
  return (
    <GestureHandlerRootView
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: 'fade_from_bottom',
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="comic/[id]" />
        <Stack.Screen name="source-series/[id]" />
        <Stack.Screen name="series/[id]" />
        <Stack.Screen name="list/[id]" />
        <Stack.Screen name="list/import" />
        <Stack.Screen
          name="reader/[id]"
          options={{ animation: 'fade', gestureEnabled: false }}
        />
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
      </Stack>
    </GestureHandlerRootView>
  );
}
