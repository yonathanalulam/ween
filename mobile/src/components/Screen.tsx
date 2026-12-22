import type { PropsWithChildren } from 'react';
import { SafeAreaView, StyleSheet, View, type ViewStyle } from 'react-native';
import { useYomuTheme } from '@/theme/theme';

export function Screen({
  children,
  style,
}: PropsWithChildren<{ style?: ViewStyle }>) {
  const { colors } = useYomuTheme();
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.body, style]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ safe: { flex: 1 }, body: { flex: 1 } });
