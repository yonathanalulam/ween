import { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ReaderMode, ThemeMode } from '@/state/appStore';
import { useAppStore } from '@/state/appStore';
import { archiveService } from '@/services/archives/NativeArchiveService';
import { remoteCbzService } from '@/services/archives/RemoteCbzService';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { getStorageUsage } from '@/services/library/storage';
import { useYomuTheme } from '@/theme/theme';
import { YomuText } from '@/components/YomuText';
import { InkButton } from '@/components/InkButton';

const MODES: {
  id: ThemeMode;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { id: 'light', label: 'Light', icon: 'sunny-outline' },
  { id: 'dark', label: 'Dark', icon: 'moon-outline' },
];

const READER_MODES: {
  id: ReaderMode;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    id: 'horizontal',
    label: 'Page by page',
    description: 'Swipe between pages',
    icon: 'swap-horizontal-outline',
  },
  {
    id: 'vertical',
    label: 'Vertical scroll',
    description: 'Pages touch edge to edge',
    icon: 'swap-vertical-outline',
  },
  {
    id: 'panels',
    label: 'Panel by panel',
    description: 'Focus on one box at a time',
    icon: 'scan-outline',
  },
];

export default function SettingsScreen() {
  const { colors } = useYomuTheme();
  const mode = useAppStore((state) => state.themeMode);
  const setMode = useAppStore((state) => state.setThemeMode);
  const readerMode = useAppStore((state) => state.readerMode);
  const setReaderMode = useAppStore((state) => state.setReaderMode);
  const wifiOnly = useAppStore((state) => state.wifiOnly);
  const setWifiOnly = useAppStore((state) => state.setWifiOnly);
  const [usage, setUsage] = useState({ archiveBytes: 0, cacheBytes: 0 });
  useEffect(() => {
    void getStorageUsage().then(setUsage);
  }, []);

  const clearCache = () =>
    Alert.alert(
      'Clear extracted pages?',
      'Your original comic files and reading progress will stay safe.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear cache',
          onPress: async () => {
            const [items, sessions] = await Promise.all([
              libraryRepository.listItems(),
              libraryRepository.listStreamingSessions(),
            ]);
            await Promise.all([
              ...items.map((item) => archiveService.clear(item.id)),
              ...sessions.map((session) => remoteCbzService.clear(session.id)),
            ]);
            setUsage(await getStorageUsage());
            Alert.alert('Cache cleared');
          },
        },
      ],
    );

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.nav}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.close, { backgroundColor: colors.elevated }]}
        >
          <Ionicons name="close" size={21} color={colors.ink} />
        </Pressable>
        <YomuText variant="label" muted>
          SETTINGS
        </YomuText>
        <View style={{ width: 43 }} />
      </View>
      <View style={styles.heading}>
        <YomuText variant="hero" style={{ fontSize: 24 }}>
          Your reading room.
        </YomuText>
        <YomuText muted>
          Make Yomu comfortable for your eyes and your connection.
        </YomuText>
      </View>
      <SettingSection title="APPEARANCE">
        <View style={styles.modes}>
          {MODES.map((entry) => {
            const active = entry.id === mode;
            return (
              <Pressable
                key={entry.id}
                onPress={() => void setMode(entry.id)}
                style={[
                  styles.mode,
                  {
                    backgroundColor: active ? colors.mossSoft : colors.elevated,
                    borderColor: active ? colors.moss : colors.line,
                  },
                ]}
              >
                <Ionicons
                  name={entry.icon}
                  size={22}
                  color={active ? colors.moss : colors.secondaryInk}
                />
                <YomuText variant="label">{entry.label}</YomuText>
                {active ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={colors.moss}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </SettingSection>
      <SettingSection title="READER">
        <View style={styles.readerModes}>
          {READER_MODES.map((entry) => {
            const active = entry.id === readerMode;
            return (
              <Pressable
                key={entry.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                onPress={() => void setReaderMode(entry.id)}
                style={[
                  styles.readerMode,
                  {
                    backgroundColor: active ? colors.mossSoft : colors.elevated,
                    borderColor: active ? colors.moss : colors.line,
                  },
                ]}
              >
                <Ionicons
                  name={entry.icon}
                  size={21}
                  color={active ? colors.moss : colors.secondaryInk}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <YomuText variant="label">{entry.label}</YomuText>
                  <YomuText variant="caption" muted>
                    {entry.description}
                  </YomuText>
                </View>
                {active ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={colors.moss}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </SettingSection>
      <SettingSection title="DOWNLOADS">
        <View style={[styles.row, { borderColor: colors.line }]}>
          <View style={{ flex: 1, gap: 3 }}>
            <YomuText variant="label">Wi-Fi only</YomuText>
            <YomuText variant="caption" muted>
              Use mobile data only when this is off.
            </YomuText>
          </View>
          <Switch
            value={wifiOnly}
            onValueChange={(value) => void setWifiOnly(value)}
            trackColor={{ false: colors.line, true: colors.moss }}
            thumbColor={colors.elevated}
          />
        </View>
      </SettingSection>
      <SettingSection title="STORAGE">
        <View
          style={[
            styles.cacheCard,
            { backgroundColor: colors.elevated, borderColor: colors.line },
          ]}
        >
          <View
            style={[styles.cacheIcon, { backgroundColor: colors.mossSoft }]}
          >
            <Ionicons name="layers-outline" size={22} color={colors.moss} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <YomuText variant="label">
              {formatBytes(usage.archiveBytes)} comics ·{' '}
              {formatBytes(usage.cacheBytes)} cache
            </YomuText>
            <YomuText variant="caption" muted>
              Clearing pages keeps original archives and progress.
            </YomuText>
          </View>
        </View>
        <InkButton label="Clear page cache" kind="soft" onPress={clearCache} />
      </SettingSection>
      <View style={[styles.about, { borderColor: colors.line }]}>
        <YomuText variant="label">Yomu · 読む</YomuText>
        <YomuText variant="caption" muted>
          Version 0.1.1 · A private library on your device.
        </YomuText>
      </View>
    </ScrollView>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function SettingSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { colors } = useYomuTheme();
  return (
    <View style={styles.section}>
      <YomuText
        variant="caption"
        style={{ color: colors.persimmon, letterSpacing: 1.7 }}
      >
        {title}
      </YomuText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 48, gap: 22 },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  close: {
    width: 43,
    height: 43,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heading: { gap: 6 },
  section: { gap: 12 },
  modes: { flexDirection: 'row', gap: 9 },
  readerModes: { gap: 9 },
  readerMode: {
    minHeight: 64,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  mode: {
    flex: 1,
    minHeight: 88,
    borderWidth: 1,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  row: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cacheCard: {
    padding: 14,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cacheIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  about: {
    paddingTop: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 3,
    alignItems: 'center',
  },
});
