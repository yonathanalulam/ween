import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import type {
  ComicDetails,
  DownloadOption,
  SourceSeries,
} from '@/domain/models';
import { sourceSeriesCandidateFromDetails } from '@/domain/sourceSeries';
import { makeId } from '@/data/id';
import { getComicsSource } from '@/services/getComics/GetComicsSource';
import { downloadService } from '@/services/downloads/AndroidDownloadService';
import { describeDownloadError } from '@/services/downloads/errorMessages';
import { findExistingCopy } from '@/services/downloads/existingCopy';
import { remoteCbzService } from '@/services/archives/RemoteCbzService';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import {
  ArchivePasswordRequiredError,
  pickAndImportComic,
} from '@/services/library/importComic';
import { useAppStore } from '@/state/appStore';
import { useYomuTheme } from '@/theme/theme';
import { Cover } from '@/components/Cover';
import { ExternalHostBrowser } from '@/components/ExternalHostBrowser';
import { HostChallenge } from '@/components/HostChallenge';
import { InkButton } from '@/components/InkButton';
import { YomuText } from '@/components/YomuText';
import { PasswordPrompt } from '@/components/PasswordPrompt';

function downloadFileName(
  suggested: string | undefined,
  mimeType: string | undefined,
  title: string,
) {
  if (suggested?.trim()) return suggested.trim();
  const extension = mimeType?.includes('pdf')
    ? 'pdf'
    : mimeType?.includes('7z')
      ? '7z'
      : mimeType?.includes('epub')
        ? 'epub'
        : mimeType?.includes('rar')
          ? 'cbr'
          : mimeType?.includes('zip')
            ? 'cbz'
            : 'download';
  return `${title}.${extension}`;
}

function HeaderButton({
  icon,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}) {
  const { colors } = useYomuTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.roundButton, { backgroundColor: colors.elevated }]}
    >
      <Ionicons name={icon} size={21} color={colors.ink} />
    </Pressable>
  );
}

export default function ComicDetailsScreen() {
  const { colors } = useYomuTheme();
  const params = useLocalSearchParams<{ id: string; url: string }>();
  const wifiOnly = useAppStore((state) => state.wifiOnly);
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const [details, setDetails] = useState<ComicDetails>();
  const [sourceSeries, setSourceSeries] = useState<SourceSeries>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [discoveringRun, setDiscoveringRun] = useState(false);
  const [challenge, setChallenge] = useState<{
    hostUrl: string;
    option: DownloadOption;
    action: 'download' | 'read';
  }>();
  const [externalHost, setExternalHost] = useState<DownloadOption>();
  const [passwordImport, setPasswordImport] =
    useState<ArchivePasswordRequiredError>();
  const [passwordImportBusy, setPasswordImportBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void getComicsSource
      .getDetails(params.url)
      .then(async (value) => {
        if (!active) return;
        setDetails(value);
        const candidate = sourceSeriesCandidateFromDetails(value);
        if (candidate) {
          const saved = await libraryRepository.saveSourceSeries(candidate);
          if (active) setSourceSeries(saved);
        }
      })
      .catch(
        (caught) =>
          active &&
          setError(
            caught instanceof Error ? caught.message : 'Could not load comic.',
          ),
      );
    return () => {
      active = false;
    };
  }, [params.url]);

  const toggleSeriesBookmark = async () => {
    if (discoveringRun) return;
    if (!sourceSeries) {
      Alert.alert(
        'Series unavailable',
        'This issue does not expose a reliable publication-run identifier.',
      );
      return;
    }
    const updated = await libraryRepository.setSourceSeriesBookmarked(
      sourceSeries.id,
      !sourceSeries.bookmarkedAt,
    );
    setSourceSeries(updated);
    refreshLibrary();
    if (updated.bookmarkedAt) {
      setDiscoveringRun(true);
      try {
        const discovered = await getComicsSource.discoverSeries(
          updated.sourceKey,
          updated.name,
        );
        if (discovered) {
          const saved = await libraryRepository.saveSourceSeries(discovered);
          setSourceSeries(saved);
          refreshLibrary();
        }
      } catch (caught) {
        Alert.alert(
          'Series refresh failed',
          caught instanceof Error
            ? caught.message
            : 'The bookmark was saved, but matching issues could not be loaded yet.',
        );
      } finally {
        setDiscoveringRun(false);
      }
    }
  };

  const chooseOption = async (option: DownloadOption) => {
    if (!details) return;
    setBusy(option.id);
    try {
      const existing = await findExistingCopy(details.id, option.url);
      if (existing.item) {
        router.push({
          pathname: '/reader/[id]',
          params: { id: existing.item.id },
        });
        return;
      }
      if (existing.activeJob || existing.completedJob) {
        router.replace('/downloads');
        return;
      }
      const probe = await downloadService.probe(option.url);
      if (probe.challengeRequired) {
        setChallenge({
          hostUrl: `${new URL(probe.resolvedUrl).origin}/`,
          option,
          action: 'download',
        });
        return;
      }
      const job = await downloadService.enqueue({
        comicId: details.id,
        title: details.title,
        sourceUrl: option.url,
        requestUrl: probe.resolvedUrl,
        sourcePageUrl: details.sourceUrl,
        fileName: downloadFileName(
          probe.suggestedFileName,
          probe.mimeType,
          details.title,
        ),
        mimeType: probe.mimeType,
        coverUrl: details.coverUrl,
        wifiOnly,
      });
      await libraryRepository.saveDownload(job);
      router.replace('/downloads');
    } catch (caught) {
      if (option.kind === 'external') {
        setExternalHost(option);
        return;
      }
      const description = describeDownloadError(
        caught,
        'Please try another link.',
      );
      Alert.alert(
        description.title,
        description.message,
        description.kind === 'forbidden' || description.kind === 'verification'
          ? [
              { text: 'Choose another copy', style: 'cancel' },
              {
                text: 'Open GetComics',
                onPress: () =>
                  void WebBrowser.openBrowserAsync(details.sourceUrl),
              },
            ]
          : undefined,
      );
    } finally {
      setBusy(undefined);
    }
  };

  const downloadExternal = async (downloadUrl: string) => {
    if (!details || !externalHost) return;
    const probe = await downloadService.probe(downloadUrl);
    if (probe.challengeRequired) {
      const option = externalHost;
      setExternalHost(undefined);
      setChallenge({
        hostUrl: `${new URL(probe.resolvedUrl).origin}/`,
        option,
        action: 'download',
      });
      return;
    }
    const job = await downloadService.enqueue({
      comicId: details.id,
      title: details.title,
      sourceUrl: externalHost.url,
      requestUrl: probe.resolvedUrl,
      sourcePageUrl: details.sourceUrl,
      fileName: downloadFileName(
        probe.suggestedFileName,
        probe.mimeType,
        details.title,
      ),
      mimeType: probe.mimeType,
      coverUrl: details.coverUrl,
      wifiOnly,
    });
    await libraryRepository.saveDownload(job);
    setExternalHost(undefined);
    router.replace('/downloads');
  };

  const readNow = async (option: DownloadOption) => {
    if (!details) return;
    const sessionId = makeId('stream');
    let downloadStarted = false;
    setBusy(`read-${option.id}`);
    try {
      const existing = await findExistingCopy(details.id, option.url);
      if (existing.item) {
        router.push({
          pathname: '/reader/[id]',
          params: { id: existing.item.id },
        });
        return;
      }
      if (existing.completedJob) {
        router.replace('/downloads');
        return;
      }
      if (existing.session) {
        router.push({
          pathname: '/reader/[id]',
          params: { id: existing.session.id, stream: '1' },
        });
        return;
      }
      const probe = await downloadService.probe(option.url);
      if (probe.challengeRequired) {
        setChallenge({
          hostUrl: `${new URL(probe.resolvedUrl).origin}/`,
          option,
          action: 'read',
        });
        return;
      }
      const remoteFormatHint = `${probe.resolvedUrl} ${probe.suggestedFileName ?? ''} ${probe.mimeType ?? ''}`;
      if (/\.(?:cbr|rar|7z|pdf|epub)(?:$|[?#\s])/i.test(remoteFormatHint)) {
        throw new Error(
          'Read now works page by page only with CBZ/ZIP copies. Download this copy first, then Yomu can prepare supported PDF, EPUB, 7z, CBR, or image files offline.',
        );
      }
      if (!probe.rangeSupported) {
        throw new Error(
          'This host does not support page-by-page reading. Download the comic first.',
        );
      }
      const inspection = await remoteCbzService.inspect(
        probe.resolvedUrl,
        sessionId,
        wifiOnly,
      );
      const job =
        existing.activeJob ??
        (await downloadService.enqueue({
          comicId: details.id,
          title: details.title,
          sourceUrl: option.url,
          requestUrl: probe.resolvedUrl,
          sourcePageUrl: details.sourceUrl,
          fileName: downloadFileName(
            probe.suggestedFileName,
            probe.mimeType,
            details.title,
          ),
          mimeType: probe.mimeType,
          coverUrl: details.coverUrl,
          wifiOnly,
        }));
      downloadStarted = true;
      if (!existing.activeJob) await libraryRepository.saveDownload(job);
      const now = new Date().toISOString();
      await libraryRepository.saveStreamingSession({
        id: sessionId,
        comicId: details.id,
        title: details.title,
        sourceUrl: probe.resolvedUrl,
        coverUrl: details.coverUrl,
        downloadJobId: job.id,
        wifiOnly,
        pageCount: inspection.pageCount,
        currentPage: 0,
        createdAt: now,
        updatedAt: now,
      });
      router.push({
        pathname: '/reader/[id]',
        params: { id: sessionId, stream: '1' },
      });
    } catch (caught) {
      await remoteCbzService.clear(sessionId).catch(() => undefined);
      const description = describeDownloadError(
        caught,
        'This copy cannot be opened before it finishes downloading.',
      );
      if (downloadStarted) {
        Alert.alert(
          'Read now unavailable',
          `${description.message}\n\nThe full download is still continuing.`,
          [
            {
              text: 'View downloads',
              onPress: () => router.replace('/downloads'),
            },
            { text: 'Stay here', style: 'cancel' },
          ],
        );
      } else {
        Alert.alert(
          description.title,
          description.message,
          description.kind === 'forbidden' ||
            description.kind === 'verification'
            ? [
                { text: 'Choose another copy', style: 'cancel' },
                {
                  text: 'Open GetComics',
                  onPress: () =>
                    void WebBrowser.openBrowserAsync(details.sourceUrl),
                },
              ]
            : [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Download instead',
                  onPress: () => void chooseOption(option),
                },
              ],
        );
      }
    } finally {
      setBusy(undefined);
    }
  };

  const importFile = async () => {
    if (!details) return;
    try {
      const item = await pickAndImportComic(details);
      if (item) {
        refreshLibrary();
        Alert.alert(
          'Added to your library',
          'Yomu has a grouping suggestion ready for review.',
          [
            { text: 'View library', onPress: () => router.replace('/') },
            { text: 'Stay here' },
          ],
        );
      }
    } catch (caught) {
      if (caught instanceof ArchivePasswordRequiredError) {
        setPasswordImport(caught);
        return;
      }
      const description = describeDownloadError(
        caught,
        'The archive could not be read.',
      );
      Alert.alert(description.title, description.message);
    }
  };

  if (!details && !error)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.moss} />
        <YomuText muted>Reading the catalog card…</YomuText>
      </View>
    );
  if (!details)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <YomuText variant="title">Couldn’t open this comic</YomuText>
        <YomuText muted>{error}</YomuText>
        <InkButton label="Go back" onPress={() => router.back()} />
      </View>
    );

  return (
    <>
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
      >
        <View style={styles.nav}>
          <HeaderButton icon="arrow-back" onPress={() => router.back()} />
          <YomuText variant="label" muted>
            COMIC DETAILS
          </YomuText>
          <HeaderButton
            icon={sourceSeries?.bookmarkedAt ? 'bookmark' : 'bookmark-outline'}
            onPress={() => void toggleSeriesBookmark()}
          />
        </View>
        <View style={styles.hero}>
          <View style={[styles.cover, { shadowColor: colors.shadow }]}>
            <Cover uri={details.coverUrl} width={174} radius={6} />
          </View>
          <View style={styles.heroCopy}>
            <YomuText
              variant="caption"
              style={{ color: colors.persimmon, letterSpacing: 1.5 }}
            >
              {details.publisher.toUpperCase()}
              {details.year ? ` · ${details.year}` : ''}
            </YomuText>
            <YomuText variant="title" style={{ fontSize: 24, lineHeight: 31 }}>
              {details.title}
            </YomuText>
            <View style={styles.meta}>
              {details.language ? (
                <YomuText variant="caption" muted>
                  {details.language}
                </YomuText>
              ) : null}
              {details.imageFormat ? (
                <YomuText variant="caption" muted>
                  • {details.imageFormat}
                </YomuText>
              ) : null}
            </View>
          </View>
        </View>
        {sourceSeries ? (
          <Pressable
            disabled={discoveringRun}
            onPress={() =>
              router.push({
                pathname: '/source-series/[id]',
                params: { id: sourceSeries.id },
              })
            }
            style={[styles.runCard, { backgroundColor: colors.mossSoft }]}
          >
            <View style={styles.runIcon}>
              {discoveringRun ? (
                <ActivityIndicator size="small" color={colors.moss} />
              ) : (
                <Ionicons name="albums-outline" size={20} color={colors.moss} />
              )}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <YomuText variant="label">
                {discoveringRun
                  ? `Finding every ${sourceSeries.name} issue…`
                  : `More in ${sourceSeries.name}`}
              </YomuText>
              <YomuText variant="caption" muted>
                {sourceSeries.issueCount} known{' '}
                {sourceSeries.issueCount === 1 ? 'issue' : 'issues'}
                {sourceSeries.startYear
                  ? ` · Run started ${sourceSeries.startYear}`
                  : ''}
              </YomuText>
            </View>
            {!discoveringRun ? (
              <Ionicons name="chevron-forward" size={18} color={colors.moss} />
            ) : null}
          </Pressable>
        ) : null}
        {details.description ? (
          <View style={[styles.description, { borderColor: colors.line }]}>
            <YomuText
              variant="caption"
              style={{ color: colors.persimmon, letterSpacing: 1.5 }}
            >
              ABOUT THIS ISSUE
            </YomuText>
            <YomuText muted>{details.description}</YomuText>
          </View>
        ) : null}
        <View style={styles.downloads}>
          <YomuText variant="title" style={{ fontSize: 18 }}>
            Choose a copy
          </YomuText>
          {details.downloadOptions.some((option) =>
            /(?:part|volume)\s*\d+/i.test(option.label),
          ) ? (
            <YomuText variant="caption" muted>
              This issue has multiple archive volumes. Start every part below;
              Yomu will combine the original filenames when the set is complete.
            </YomuText>
          ) : null}
          {details.downloadOptions.length ? (
            details.downloadOptions.map((option) =>
              option.kind === 'direct' ? (
                <View
                  key={option.id}
                  style={[
                    styles.option,
                    {
                      backgroundColor: colors.elevated,
                      borderColor: colors.line,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.hostIcon,
                      { backgroundColor: colors.mossSoft },
                    ]}
                  >
                    <Ionicons
                      name="book-outline"
                      size={19}
                      color={colors.moss}
                    />
                  </View>
                  <View style={styles.optionCopy}>
                    <YomuText variant="label">{option.label}</YomuText>
                    <YomuText variant="caption" muted>
                      {option.host}
                      {option.sizeLabel ? ` · ${option.sizeLabel}` : ''}
                    </YomuText>
                    <View style={styles.optionActions}>
                      <Pressable
                        disabled={Boolean(busy)}
                        onPress={() => void readNow(option)}
                        style={[
                          styles.readNow,
                          { backgroundColor: colors.ink },
                        ]}
                      >
                        {busy === `read-${option.id}` ? (
                          <ActivityIndicator
                            size="small"
                            color={colors.background}
                          />
                        ) : (
                          <>
                            <Ionicons
                              name="play"
                              size={14}
                              color={colors.background}
                            />
                            <YomuText
                              variant="caption"
                              style={{ color: colors.background }}
                            >
                              Read now
                            </YomuText>
                          </>
                        )}
                      </Pressable>
                      <Pressable
                        accessibilityLabel="Download for offline reading"
                        disabled={Boolean(busy)}
                        onPress={() => void chooseOption(option)}
                        style={[
                          styles.downloadOnly,
                          { borderColor: colors.line },
                        ]}
                      >
                        {busy === option.id ? (
                          <ActivityIndicator size="small" color={colors.moss} />
                        ) : (
                          <Ionicons
                            name="arrow-down"
                            size={17}
                            color={colors.moss}
                          />
                        )}
                      </Pressable>
                    </View>
                  </View>
                </View>
              ) : (
                <Pressable
                  key={option.id}
                  onPress={() => void chooseOption(option)}
                  disabled={Boolean(busy)}
                  style={({ pressed }) => [
                    styles.option,
                    {
                      backgroundColor: colors.elevated,
                      borderColor: colors.line,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.hostIcon,
                      { backgroundColor: colors.surface },
                    ]}
                  >
                    <Ionicons
                      name="open-outline"
                      size={19}
                      color={colors.moss}
                    />
                  </View>
                  <View style={styles.optionCopy}>
                    <YomuText variant="label">{option.label}</YomuText>
                    <YomuText variant="caption" muted>
                      {option.host}
                      {option.sizeLabel ? ` · ${option.sizeLabel}` : ''} · Opens
                      in Yomu
                    </YomuText>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={colors.faintInk}
                  />
                </Pressable>
              ),
            )
          ) : (
            <YomuText muted>
              No usable links were found on this page. You can download the file
              in your browser and import it below.
            </YomuText>
          )}
        </View>
        <View style={[styles.importCard, { backgroundColor: colors.mossSoft }]}>
          <View style={styles.importCopy}>
            <YomuText variant="label">Already have the file?</YomuText>
            <YomuText variant="caption" muted>
              Import an archive, PDF, EPUB, 7z, or image file. Select all RAR
              volumes together for multipart comics.
            </YomuText>
          </View>
          <InkButton
            label="Import"
            icon="folder-open-outline"
            kind="ghost"
            onPress={() => void importFile()}
          />
        </View>
        <YomuText variant="caption" muted style={styles.sourceNote}>
          Catalog and file links are provided by GetComics. Yomu stores only
          files you choose on this device.
        </YomuText>
      </ScrollView>
      {challenge ? (
        <HostChallenge
          hostUrl={challenge.hostUrl}
          onClose={() => setChallenge(undefined)}
          onRetry={() => {
            const pending = challenge;
            setChallenge(undefined);
            if (pending.action === 'read') void readNow(pending.option);
            else void chooseOption(pending.option);
          }}
        />
      ) : null}
      {externalHost && details ? (
        <ExternalHostBrowser
          url={externalHost.url}
          title={details.title}
          onClose={() => setExternalHost(undefined)}
          onDownload={downloadExternal}
        />
      ) : null}
      <PasswordPrompt
        visible={Boolean(passwordImport)}
        busy={passwordImportBusy}
        onCancel={() => setPasswordImport(undefined)}
        onSubmit={async (password) => {
          if (!passwordImport) return;
          setPasswordImportBusy(true);
          try {
            await passwordImport.retry(password);
            setPasswordImport(undefined);
            refreshLibrary();
            Alert.alert(
              'Added to your library',
              'The protected archive is ready to read.',
            );
          } catch (retryError) {
            const description = describeDownloadError(
              retryError,
              'The archive password did not open this file.',
            );
            Alert.alert(description.title, description.message);
          } finally {
            setPasswordImportBusy(false);
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 48,
    gap: 28,
  },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  roundButton: {
    width: 43,
    height: 43,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: { flexDirection: 'row', alignItems: 'flex-end', gap: 22, marginTop: 6 },
  cover: {
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 11 },
    elevation: 8,
  },
  heroCopy: { flex: 1, gap: 10, paddingBottom: 5 },
  meta: { flexDirection: 'row', gap: 7 },
  description: {
    gap: 10,
    paddingVertical: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  downloads: { gap: 12 },
  option: {
    minHeight: 72,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  hostIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCopy: { flex: 1, gap: 2 },
  optionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 9,
  },
  readNow: {
    minHeight: 38,
    borderRadius: 99,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  downloadOnly: {
    width: 40,
    height: 38,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  importCard: {
    padding: 16,
    borderRadius: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  runCard: {
    padding: 15,
    borderRadius: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  runIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  importCopy: { flex: 1, gap: 4 },
  sourceNote: { textAlign: 'center', paddingHorizontal: 12 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    gap: 14,
  },
});
