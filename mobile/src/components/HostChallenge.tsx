import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import WebView from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useYomuTheme } from '@/theme/theme';
import { YomuNative } from '@/services/native';
import { InkButton } from './InkButton';
import { YomuText } from './YomuText';

type Props = {
  hostUrl: string;
  onClose: () => void;
  onRetry: () => void;
};

export function HostChallenge({ hostUrl, onClose, onRetry }: Props) {
  const { colors } = useYomuTheme();
  const insets = useSafeAreaInsets();
  const host = new URL(hostUrl).hostname;
  const [hasClearance, setHasClearance] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => {
      void YomuNative?.hasChallengeClearance(hostUrl)
        .then((value) => {
          if (active) setHasClearance(value);
        })
        .catch(() => undefined);
    };
    check();
    const timer = setInterval(check, 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [hostUrl]);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.background,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            accessibilityLabel="Close verification"
            onPress={onClose}
            style={[styles.close, { backgroundColor: colors.elevated }]}
          >
            <Ionicons name="close" size={22} color={colors.ink} />
          </Pressable>
          <View style={styles.heading}>
            <YomuText variant="label">Verify file host</YomuText>
            <YomuText variant="caption" muted numberOfLines={1}>
              {host}
            </YomuText>
          </View>
        </View>
        <View
          style={[
            styles.explainer,
            { backgroundColor: colors.mossSoft, borderColor: colors.line },
          ]}
        >
          <Ionicons
            name="information-circle-outline"
            size={22}
            color={colors.moss}
          />
          <View style={styles.explainerCopy}>
            <YomuText variant="label">Why am I seeing this?</YomuText>
            <YomuText variant="caption" muted>
              This file host uses a browser security check. Yomu cannot start
              the download until the host trusts this browser session.
            </YomuText>
          </View>
        </View>
        <YomuText muted style={styles.instructions}>
          {hasClearance
            ? 'The browser check is complete. Tap Try this copy again to continue in Yomu.'
            : 'Complete the check in the page below. When it finishes, return here and tap Try this copy again.'}
        </YomuText>
        <WebView
          source={{ uri: hostUrl }}
          originWhitelist={Platform.OS === 'ios' ? ['*'] : ['https://*', 'http://*']}
          javaScriptEnabled
          domStorageEnabled
          thirdPartyCookiesEnabled
          sharedCookiesEnabled
          incognito={false}
          userAgent={
            Platform.OS === 'ios'
              ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
              : undefined
          }
          allowFileAccess={false}
          allowUniversalAccessFromFileURLs={false}
          javaScriptCanOpenWindowsAutomatically={false}
          mediaCapturePermissionGrantType="deny"
          onShouldStartLoadWithRequest={({ url }) =>
            (Platform.OS !== 'ios' || url === 'about:blank' || /^https?:\/\//i.test(url)) &&
            !/\.(?:cbz|cbr|zip|rar|7z|epub|pdf)(?:[?#]|$)/i.test(url)
          }
          style={[styles.webView, { backgroundColor: colors.elevated }]}
          startInLoadingState
        />
        <View style={styles.footer}>
          <YomuText variant="caption" muted>
            If the check keeps looping, choose another copy or download the file
            in your browser and import it into Yomu.
          </YomuText>
          <InkButton
            label="Try this copy again"
            icon="refresh-outline"
            onPress={onRetry}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  close: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heading: { flex: 1, gap: 2 },
  instructions: { paddingHorizontal: 20, paddingBottom: 12 },
  explainer: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 20,
    marginBottom: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
  },
  explainerCopy: { flex: 1, gap: 4 },
  webView: { flex: 1 },
  footer: { padding: 20, gap: 12 },
});
