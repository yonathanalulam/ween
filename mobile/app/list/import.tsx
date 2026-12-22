import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { decodeSharedReadingList } from '@/services/lists/readingListSharing';
import { importSharedReadingList } from '@/services/lists/importSharedReadingList';
import { useYomuTheme } from '@/theme/theme';
import { YomuText } from '@/components/YomuText';

export default function ImportListScreen() {
  const { colors } = useYomuTheme();
  const { data } = useLocalSearchParams<{ data?: string }>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const payload = decodeSharedReadingList(data ?? '');
        const list = await importSharedReadingList(payload);
        if (active) {
          router.replace({ pathname: '/list/[id]', params: { id: list.id } });
        }
      } catch (caught) {
        if (!active) return;
        const message =
          caught instanceof Error
            ? caught.message
            : 'That shared list could not be imported.';
        setError(message);
        Alert.alert('Could not import list', message, [
          { text: 'Back to Library', onPress: () => router.replace('/') },
        ]);
      }
    })();
    return () => {
      active = false;
    };
  }, [data]);

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: 28,
        backgroundColor: colors.background,
      }}
    >
      {error ? null : <ActivityIndicator color={colors.moss} />}
      <YomuText variant="title">
        {error ? 'Shared list unavailable' : 'Importing shared list…'}
      </YomuText>
      {error ? <YomuText muted>{error}</YomuText> : null}
    </View>
  );
}
