import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ComicSummary } from '@/domain/models';
import { Cover } from './Cover';
import { YomuText } from './YomuText';
import { useYomuTheme } from '@/theme/theme';
import { PressableScale } from './PressableScale';

export function ComicCard({
  comic,
  width,
  onPress,
  onAddToList,
}: {
  comic: ComicSummary;
  width: number;
  onPress: () => void;
  onAddToList?: () => void;
}) {
  const { colors } = useYomuTheme();
  const coverWidth = width;
  return (
    <PressableScale
      onPress={onPress}
      style={[
        styles.card,
        {
          width,
          backgroundColor: colors.background,
          borderColor: colors.line,
        },
      ]}
    >
      <View style={[styles.coverShadow, { shadowColor: colors.shadow }]}>
        <Cover uri={comic.coverUrl} width={coverWidth} radius={3} />
        {onAddToList ? (
          <View style={styles.coverAction}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Add ${comic.title} to a list`}
              onPress={onAddToList}
              style={[styles.add, { backgroundColor: colors.elevated }]}
            >
              <Ionicons name="list-outline" size={17} color={colors.ink} />
            </PressableScale>
          </View>
        ) : null}
      </View>
      <View style={styles.footer}>
        <View style={styles.copy}>
          <YomuText variant="label" numberOfLines={2} style={styles.title}>
            {comic.title}
          </YomuText>
          <YomuText variant="caption" style={{ color: colors.persimmon }}>
            {comic.publisher}
            {comic.year ? ` · ${comic.year}` : ''}
          </YomuText>
        </View>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 6,
    borderRadius: 3,
    borderWidth: 0,
    padding: 0,
  },
  coverShadow: {
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  title: { marginTop: 3, minHeight: 32, fontSize: 11, lineHeight: 16 },
  footer: { gap: 4 },
  copy: { gap: 2 },
  coverAction: { position: 'absolute', top: 3, right: 3 },
  add: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
