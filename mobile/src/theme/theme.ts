import { useColorScheme } from 'react-native';
import { useAppStore } from '@/state/appStore';

export const lightColors = {
  background: '#EDEEDF',
  surface: '#E2E6D5',
  elevated: '#F6F6EB',
  ink: '#28352D',
  secondaryInk: '#606C58',
  faintInk: '#68735F',
  moss: '#526747',
  mossSoft: '#DCE3CF',
  persimmon: '#B8440A',
  accent: '#ED6B24',
  onAccent: '#20291E',
  progress: '#C35216',
  progressTrack: '#CBD2BD',
  header: '#28352D',
  headerInk: '#EDEFDF',
  tool: '#DCE0CF',
  toolBorder: '#A7B19A',
  line: '#BAC2AB',
  shadow: '#28352D',
  reader: '#EDEEDF',
  danger: '#A23D31',
};

export const darkColors: typeof lightColors = {
  background: '#181F1B',
  surface: '#1D271F',
  elevated: '#232D25',
  ink: '#E6E8D7',
  secondaryInk: '#ACB8A1',
  faintInk: '#9AA88E',
  moss: '#ABC394',
  mossSoft: '#344232',
  persimmon: '#FF8848',
  accent: '#ED6B24',
  onAccent: '#20291E',
  progress: '#FF8848',
  progressTrack: '#414E3A',
  header: '#243026',
  headerInk: '#EDEFDF',
  tool: '#344232',
  toolBorder: '#5B6B50',
  line: '#465340',
  shadow: '#000000',
  reader: '#181F1B',
  danger: '#F29C8C',
};

export type Colors = typeof lightColors;

export function useYomuTheme() {
  const system = useColorScheme();
  const mode = useAppStore((state) => state.themeMode);
  const dark = mode === 'dark' || (mode === 'system' && system === 'dark');
  return { colors: dark ? darkColors : lightColors, dark, mode };
}

export const fonts = {
  regular: 'DMSans_500Medium',
  medium: 'DMSans_600SemiBold',
  semibold: 'DMSans_700Bold',
  wordmark: 'NotoSerifJP_700Bold',
};
