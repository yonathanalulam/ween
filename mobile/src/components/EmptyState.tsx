import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { YomuText } from './YomuText';
import { useYomuTheme } from '@/theme/theme';

export function EmptyState({
  icon = 'leaf-outline',
  title,
  message,
  action,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  const { colors } = useYomuTheme();
  return (
    <View style={styles.container}>
      <View style={[styles.icon, { backgroundColor: colors.mossSoft }]}>
        <Ionicons name={icon} size={28} color={colors.moss} />
      </View>
      <YomuText variant="title" style={{ fontSize: 20 }}>
        {title}
      </YomuText>
      <YomuText muted style={styles.message}>
        {message}
      </YomuText>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 64,
    paddingHorizontal: 32,
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  message: { textAlign: 'center', maxWidth: 320 },
});
