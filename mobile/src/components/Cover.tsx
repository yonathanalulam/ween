import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useYomuTheme } from '@/theme/theme';
import { ensureCoverUrl } from '@/services/library/coverCache';

export function Cover({
  uri,
  width,
  radius = 4,
}: {
  uri?: string;
  width: number;
  radius?: number;
}) {
  const { colors } = useYomuTheme();
  const [cachedUri, setCachedUri] = useState<string>();
  const height = Math.round(width * 1.52);
  useEffect(() => {
    let active = true;
    setCachedUri(undefined);
    if (uri && /^https?:\/\//i.test(uri)) {
      void ensureCoverUrl(uri).then((localUri) => {
        if (active && localUri) setCachedUri(localUri);
      });
    }
    return () => {
      active = false;
    };
  }, [uri]);
  if (!uri) {
    return (
      <View
        style={[
          styles.placeholder,
          {
            width,
            height,
            borderRadius: radius,
            backgroundColor: colors.surface,
            borderColor: colors.line,
          },
        ]}
      >
        <View style={[styles.mark, { borderColor: colors.moss }]} />
        <Ionicons
          name="book-outline"
          size={Math.max(24, width * 0.23)}
          color={colors.moss}
        />
      </View>
    );
  }
  const sourceUri = cachedUri ?? uri;
  return (
    <Image
      source={{ uri: sourceUri }}
      cachePolicy="memory-disk"
      contentFit="cover"
      recyclingKey={uri}
      transition={240}
      style={{
        width,
        height,
        borderRadius: radius,
        backgroundColor: colors.surface,
      }}
    />
  );
}

const styles = StyleSheet.create({
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  mark: {
    position: 'absolute',
    width: '72%',
    height: '88%',
    borderWidth: 1,
    opacity: 0.35,
  },
});
