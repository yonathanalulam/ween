import { StyleSheet, View } from 'react-native';
import { YomuText } from './YomuText';
import { useYomuTheme } from '@/theme/theme';

export function SectionHeading({
  eyebrow,
  title,
  action,
}: {
  eyebrow?: string;
  title: string;
  action?: React.ReactNode;
}) {
  const { colors } = useYomuTheme();
  return (
    <View style={styles.row}>
      <View style={styles.copy}>
        {eyebrow ? (
          <YomuText
            variant="caption"
            style={{
              color: colors.persimmon,
              letterSpacing: 1.8,
              textTransform: 'uppercase',
            }}
          >
            {eyebrow}
          </YomuText>
        ) : null}
        <YomuText variant="title">{title}</YomuText>
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  copy: { gap: 2 },
});
