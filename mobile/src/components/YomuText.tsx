import type { TextProps } from 'react-native';
import { Text } from 'react-native';
import { fonts, useYomuTheme } from '@/theme/theme';

type Props = TextProps & {
  variant?: 'body' | 'label' | 'title' | 'hero' | 'caption';
  muted?: boolean;
};

export function YomuText({ variant = 'body', muted, style, ...props }: Props) {
  const { colors } = useYomuTheme();
  const presets = {
    body: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 20 },
    label: {
      fontFamily: fonts.medium,
      fontSize: 12,
      lineHeight: 17,
      letterSpacing: 0.15,
    },
    title: {
      fontFamily: fonts.semibold,
      fontSize: 22,
      lineHeight: 29,
      letterSpacing: -0.4,
    },
    hero: {
      fontFamily: fonts.semibold,
      fontSize: 26,
      lineHeight: 33,
      letterSpacing: -1,
    },
    caption: { fontFamily: fonts.medium, fontSize: 10, lineHeight: 15 },
  } as const;
  return (
    <Text
      {...props}
      style={[
        presets[variant],
        { color: muted ? colors.secondaryInk : colors.ink },
        style,
      ]}
    />
  );
}
