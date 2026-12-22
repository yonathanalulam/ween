import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  findNodeHandle,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import WebView from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useYomuTheme } from '@/theme/theme';
import { downloadErrorText } from '@/services/downloads/errorMessages';
import { YomuNative } from '@/services/native';
import { InkButton } from './InkButton';
import { YomuText } from './YomuText';

type Props = {
  url: string;
  title: string;
  onClose: () => void;
  onDownload: (url: string) => Promise<void>;
};

const downloadBridge = `
(function() {
  if (window.__yomuDownloadBridgeInstalled) return true;
  window.__yomuDownloadBridgeInstalled = true;
  document.addEventListener('click', function(event) {
    var target = event.target;
    var anchor = target && target.closest ? target.closest('a') : null;
    var href = anchor && anchor.href ? anchor.href : '';
    if (!href || !anchor.hasAttribute('download')) return;
    event.preventDefault();
    event.stopPropagation();
    window.ReactNativeWebView.postMessage('yomu-download|' + JSON.stringify({downloadUrl: href}));
  }, true);
})();
true;
`;

export function ExternalHostBrowser({
  url,
  title,
  onClose,
  onDownload,
}: Props) {
  const { colors } = useYomuTheme();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const capturing = useRef(false);
  const container = useRef<View>(null);
  const [currentUrl, setCurrentUrl] = useState(url);
  const [error, setError] = useState<string>();

  const captureDownload = async (downloadUrl: string, fromHost = false) => {
    if (capturing.current) return;
    if (!/^https?:\/\//i.test(downloadUrl)) {
      setError(
        'This host generated a browser-only file. Download it in your browser, then import it into Yomu.',
      );
      return;
    }
    capturing.current = true;
    setBusy(true);
    setError(undefined);
    try {
      // A host page can send bridge messages without a real user tap.
      if (Platform.OS === 'ios' && fromHost) {
        const approved = await new Promise<boolean>(resolve => {
          Alert.alert('Save this comic?', `Download the file offered by ${new URL(downloadUrl).hostname}?`, [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Save', onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) });
        });
        if (!approved) return;
      }
      await onDownload(downloadUrl);
    } catch (caught) {
      setError(
        downloadErrorText(caught, 'Yomu could not start this download.'),
      );
    } finally {
      capturing.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View
        ref={container}
        collapsable={false}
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
            accessibilityLabel="Close host browser"
            onPress={onClose}
            style={[styles.close, { backgroundColor: colors.elevated }]}
          >
            <Ionicons name="close" size={22} color={colors.ink} />
          </Pressable>
          <View style={styles.heading}>
            <YomuText variant="label">Download from host</YomuText>
            <YomuText variant="caption" muted numberOfLines={1}>
              {title}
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
          <YomuText variant="caption" muted style={styles.explainerText}>
            Navigate to the host’s download button. When it offers the comic
            file, Yomu will save it here regardless of its format. Reader
            support is checked after the download finishes.
          </YomuText>
        </View>
        <WebView
          source={{ uri: url }}
          originWhitelist={Platform.OS === 'ios' ? ['*'] : ['https://*', 'http://*']}
          onShouldStartLoadWithRequest={({ url }) =>
            Platform.OS !== 'ios' || url === 'about:blank' || /^https?:\/\//i.test(url)
          }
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
          onFileDownload={({ nativeEvent }) => {
            void captureDownload(nativeEvent.downloadUrl, true);
          }}
          injectedJavaScriptBeforeContentLoaded={downloadBridge}
          injectedJavaScript={downloadBridge}
          onLoadStart={({ nativeEvent }) => {
            setCurrentUrl(nativeEvent.url);
            const viewTag = findNodeHandle(container.current);
            if (viewTag != null && YomuNative?.captureBrowserDownloads) {
              void YomuNative.captureBrowserDownloads(viewTag).catch(() =>
                setError(
                  'Automatic download capture is unavailable. Use “Download this file” once the host opens the file link.',
                ),
              );
            }
          }}
          onMessage={({ nativeEvent }) => {
            if (!nativeEvent.data.startsWith('yomu-download|')) return;
            try {
              const payload = JSON.parse(
                nativeEvent.data.slice('yomu-download|'.length),
              );
              if (typeof payload.downloadUrl === 'string') {
                void captureDownload(payload.downloadUrl, true);
              }
            } catch {
              setError('The host did not provide a usable download link.');
            }
          }}
          onError={({ nativeEvent }) => setError(nativeEvent.description)}
          style={[styles.webView, { backgroundColor: colors.elevated }]}
          startInLoadingState
          renderLoading={() => (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.moss} />
              <YomuText muted>Opening the file host…</YomuText>
            </View>
          )}
        />
        <View style={styles.footer}>
          {error ? (
            <YomuText variant="caption" style={{ color: colors.danger }}>
              {error}
            </YomuText>
          ) : null}
          {busy ? (
            <View style={styles.downloading}>
              <ActivityIndicator size="small" color={colors.moss} />
              <YomuText variant="caption" muted>
                Preparing this copy…
              </YomuText>
            </View>
          ) : null}
          <InkButton
            label="Download this file"
            icon="download-outline"
            kind="soft"
            loading={busy}
            onPress={() => void captureDownload(currentUrl)}
          />
          <InkButton
            label="Close"
            icon="close-outline"
            kind="ghost"
            onPress={onClose}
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
  explainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginHorizontal: 20,
    marginBottom: 12,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
  },
  explainerText: { flex: 1 },
  webView: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  footer: { padding: 20, gap: 12 },
  downloading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
