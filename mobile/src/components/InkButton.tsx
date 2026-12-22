import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { YomuText } from './YomuText';
import { useYomuTheme } from '@/theme/theme';
import { PressableScale } from './PressableScale';

type Props = {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  kind?: 'filled' | 'soft' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
};

export function InkButton({
  label,
  onPress,
  icon,
  kind = 'filled',
  loading,
  disabled,
}: Props) {
  const { colors } = useYomuTheme();
  const filled = kind === 'filled';
  const backgroundColor = filled
    ? colors.accent
    : kind === 'soft'
      ? colors.mossSoft
      : 'transparent';
  const color = filled ? colors.onAccent : colors.ink;
  return (
    <PressableScale
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={[styles.button, { backgroundColor, opacity: disabled ? 0.45 : 1 }]}
    >
      {loading ? (
        <ActivityIndicator color={color} size="small" />
      ) : (
        <View style={styles.content}>
          {icon ? <Ionicons name={icon} size={17} color={color} /> : null}
          <YomuText variant="label" style={{ color }}>
            {label}
          </YomuText>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
