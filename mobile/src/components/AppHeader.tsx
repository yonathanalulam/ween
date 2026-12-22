import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { fonts, useYomuTheme } from '@/theme/theme';
import { useAppStore } from '@/state/appStore';
import {
  ArchivePasswordRequiredError,
  pickAndImportComic,
  pickAndImportImageFolder,
} from '@/services/library/importComic';
import { describeDownloadError } from '@/services/downloads/errorMessages';
import { PressableScale } from './PressableScale';
import { PasswordPrompt } from './PasswordPrompt';

export function AppHeader() {
  const { colors } = useYomuTheme();
  const insets = useSafeAreaInsets();
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const [passwordImport, setPasswordImport] =
    useState<ArchivePasswordRequiredError>();
  const [busy, setBusy] = useState(false);
  const importFiles = async (images = false) => {
    try {
      const item = await (images
        ? pickAndImportImageFolder()
        : pickAndImportComic());
      if (item) refreshLibrary();
    } catch (error) {
      if (error instanceof ArchivePasswordRequiredError) {
        setPasswordImport(error);
        return;
      }
      const description = describeDownloadError(
        error,
        'The selected file could not be imported.',
      );
      Alert.alert(description.title, description.message);
    }
  };

  return (
    <View style={{ backgroundColor: colors.header, paddingTop: insets.top }}>
      <StatusBar style="light" />
      <View style={styles.row}>
        <View style={styles.brand}>
          <Text style={[styles.wordmark, { color: colors.headerInk }]}>
            読む
          </Text>
          <Text
            style={[
              styles.signature,
              { color: colors.headerInk, borderLeftColor: colors.toolBorder },
            ]}
          >
            YOMU{'\n'}FIELD ARCHIVE
          </Text>
        </View>
        <View style={styles.actions}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Import comics"
            onPress={() =>
              Alert.alert(
                'Import comics',
                'Choose what to add to your library.',
                [
                  {
                    text: 'Comic files / multipart archives',
                    onPress: () => void importFiles(),
                  },
                  {
                    text: 'Image folder',
                    onPress: () => void importFiles(true),
                  },
                  { text: 'Cancel', style: 'cancel' },
                ],
              )
            }
            style={styles.target}
          >
            <View
              style={[
                styles.key,
                {
                  backgroundColor: colors.tool,
                  borderColor: colors.toolBorder,
                },
              ]}
            >
              <Ionicons name="add-outline" size={19} color={colors.ink} />
            </View>
          </PressableScale>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => router.push('/settings')}
            style={styles.target}
          >
            <View
              style={[
                styles.key,
                {
                  backgroundColor: colors.tool,
                  borderColor: colors.toolBorder,
                },
              ]}
            >
              <Ionicons name="settings-outline" size={17} color={colors.ink} />
            </View>
          </PressableScale>
        </View>
      </View>
      <PasswordPrompt
        visible={Boolean(passwordImport)}
        busy={busy}
        onCancel={() => setPasswordImport(undefined)}
        onSubmit={async (password) => {
          if (!passwordImport) return;
          setBusy(true);
          try {
            await passwordImport.retry(password);
            setPasswordImport(undefined);
            refreshLibrary();
          } catch (error) {
            const description = describeDownloadError(
              error,
              'The archive could not be opened.',
            );
            Alert.alert(description.title, description.message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  wordmark: { fontFamily: fonts.wordmark, fontSize: 23, lineHeight: 32 },
  signature: {
    fontFamily: fonts.medium,
    fontSize: 8,
    lineHeight: 12,
    letterSpacing: 1,
    borderLeftWidth: 1,
    paddingLeft: 10,
  },
  actions: { flexDirection: 'row' },
  target: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  key: {
    width: 34,
    height: 34,
    borderWidth: 1,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
});
