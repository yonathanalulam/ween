import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import type { DownloadJob } from '@/domain/models';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { downloadService } from '@/services/downloads/AndroidDownloadService';
import { describeDownloadError } from '@/services/downloads/errorMessages';
import { reconcileDownloads } from '@/services/downloads/reconcileDownloads';
import { importCompletedDownload } from '@/services/library/importComic';
import { useAppStore } from '@/state/appStore';
import { useYomuTheme } from '@/theme/theme';
import { YomuText } from '@/components/YomuText';
import { Cover } from '@/components/Cover';
import { EmptyState } from '@/components/EmptyState';
import { InkButton } from '@/components/InkButton';
import { SegmentedProgress } from '@/components/SegmentedProgress';
import { PasswordPrompt } from '@/components/PasswordPrompt';

function fileSize(bytes?: number) {
  if (!bytes || bytes < 0) return 'Size unknown';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DownloadsScreen() {
  const { colors } = useYomuTheme();
  const wifiOnly = useAppStore((state) => state.wifiOnly);
  const setWifiOnly = useAppStore((state) => state.setWifiOnly);
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [passwordJob, setPasswordJob] = useState<DownloadJob>();
  const [passwordBusy, setPasswordBusy] = useState(false);

  const reconcile = useCallback(async () => {
    try {
      const result = await reconcileDownloads();
      setJobs(result.jobs);
      if (result.libraryChanged) refreshLibrary();
    } finally {
      setRefreshing(false);
    }
  }, [refreshLibrary]);

  useFocusEffect(
    useCallback(() => {
      void reconcile();
    }, [reconcile]),
  );
  useEffect(() => {
    if (!jobs.some((job) => job.state === 'queued' || job.state === 'running'))
      return;
    const timer = setInterval(() => void reconcile(), 1800);
    return () => clearInterval(timer);
  }, [jobs, reconcile]);

  const cancel = async (job: DownloadJob) => {
    await downloadService.cancel(job);
    const updated = {
      ...job,
      state: 'cancelled' as const,
      updatedAt: new Date().toISOString(),
    };
    await libraryRepository.saveDownload(updated);
    void reconcile();
  };

  const retry = async (job: DownloadJob) => {
    try {
      const replacement = await downloadService.retry(job, wifiOnly);
      await libraryRepository.saveDownload(replacement);
      void reconcile();
    } catch (error) {
      const description = describeDownloadError(
        error,
        'Could not restart the download.',
      );
      Alert.alert(description.title, description.message);
    }
  };

  const retryReading = async (job: DownloadJob) => {
    try {
      const item = await importCompletedDownload(job);
      await libraryRepository.saveDownload({
        ...job,
        readable: true,
        detectedFormat: item.fileFormat,
        error: undefined,
      });
      refreshLibrary();
      await reconcile();
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : 'Yomu cannot read this file yet.';
      await libraryRepository.saveDownload({
        ...job,
        readable: false,
        error: message,
      });
      await reconcile();
      Alert.alert('File saved; unable to open', message);
    }
  };

  const openPasswordProtected = async (password: string) => {
    if (!passwordJob) return;
    setPasswordBusy(true);
    try {
      const item = await importCompletedDownload(passwordJob, password);
      const updated = {
        ...passwordJob,
        readable: true,
        detectedFormat: item.fileFormat,
        error: undefined,
        updatedAt: new Date().toISOString(),
      };
      await libraryRepository.saveDownload(updated);
      setPasswordJob(undefined);
      refreshLibrary();
      void reconcile();
    } catch (caught) {
      const description = describeDownloadError(
        caught,
        'Yomu could not open this password-protected archive.',
      );
      Alert.alert(description.title, description.message);
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background, flex: 1 }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.moss}
          onRefresh={() => {
            setRefreshing(true);
            void reconcile();
          }}
        />
      }
    >
      <View style={styles.intro}>
        <YomuText variant="hero" style={{ fontSize: 24 }}>
          Downloads
        </YomuText>
        <YomuText muted>
          Transfers continue in the background. Reopen Downloads to check progress.
        </YomuText>
      </View>
      <View style={[styles.wifi, { backgroundColor: colors.mossSoft }]}>
        <View style={[styles.wifiIcon, { backgroundColor: colors.elevated }]}>
          <Ionicons name="wifi-outline" size={21} color={colors.moss} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <YomuText variant="label">Wi-Fi only</YomuText>
          <YomuText variant="caption" muted>
            Apply to new downloads
          </YomuText>
        </View>
        <Switch
          value={wifiOnly}
          onValueChange={(value) => void setWifiOnly(value)}
          trackColor={{ false: colors.line, true: colors.moss }}
          thumbColor={colors.elevated}
        />
      </View>
      {!jobs.length ? (
        <EmptyState
          icon="arrow-down-circle-outline"
          title="No downloads yet"
          message="Choose a direct copy in Search. Browser downloads can be imported from your Library."
          action={
            <InkButton
              label="Browse comics"
              icon="compass-outline"
              onPress={() => router.replace('/search')}
            />
          }
        />
      ) : (
        <View style={styles.jobs}>
          {jobs.map((job) => (
            <DownloadRow
              key={job.id}
              job={job}
              onOpenDetails={
                job.sourcePageUrl
                  ? () =>
                      router.push({
                        pathname: '/comic/[id]',
                        params: { id: job.comicId, url: job.sourcePageUrl! },
                      })
                  : undefined
              }
              onCancel={() => void cancel(job)}
              onRetry={() => void retry(job)}
              onPassword={() => setPasswordJob(job)}
              onTryReading={() => void retryReading(job)}
            />
          ))}
        </View>
      )}
      <PasswordPrompt
        visible={Boolean(passwordJob)}
        busy={passwordBusy}
        onCancel={() => setPasswordJob(undefined)}
        onSubmit={(password) => void openPasswordProtected(password)}
      />
    </ScrollView>
  );
}

function DownloadRow({
  job,
  onOpenDetails,
  onCancel,
  onRetry,
  onPassword,
  onTryReading,
}: {
  job: DownloadJob;
  onOpenDetails?: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onPassword: () => void;
  onTryReading: () => void;
}) {
  const { colors } = useYomuTheme();
  const active = job.state === 'queued' || job.state === 'running';
  const icon =
    job.state === 'completed'
      ? 'checkmark'
      : job.state === 'failed'
        ? 'alert'
        : job.state === 'cancelled'
          ? 'close'
          : 'arrow-down';
  const needsAnotherCopy =
    job.state === 'failed' &&
    /403|denied access|refused the download|verification|no longer available/i.test(
      job.error ?? '',
    );
  return (
    <View
      style={[
        styles.job,
        { backgroundColor: colors.elevated, borderColor: colors.line },
      ]}
    >
      <Pressable
        disabled={!onOpenDetails}
        onPress={onOpenDetails}
        accessibilityLabel={onOpenDetails ? 'Open comic details' : undefined}
      >
        <Cover uri={job.coverUrl} width={40} radius={3} />
      </Pressable>
      <View style={styles.jobCopy}>
        {onOpenDetails ? (
          <Pressable onPress={onOpenDetails}>
            <YomuText variant="label" numberOfLines={2}>
              {job.title}
            </YomuText>
          </Pressable>
        ) : (
          <YomuText variant="label" numberOfLines={2}>
            {job.title}
          </YomuText>
        )}
        {onOpenDetails ? (
          <Pressable onPress={onOpenDetails}>
            <YomuText variant="caption" style={{ color: colors.moss }}>
              View comic details →
            </YomuText>
          </Pressable>
        ) : null}
        <YomuText variant="caption" muted>
          {job.state === 'queued'
            ? 'Waiting for transfer'
            : job.state === 'running'
              ? `${Math.round(job.progress * 100)}% · ${fileSize(job.bytesDownloaded)}`
              : job.state === 'completed'
                ? job.readable === false
                  ? /password|encrypted/i.test(job.error ?? '')
                    ? 'Downloaded · password required to read'
                    : 'Downloaded · reader unavailable'
                  : job.readable
                    ? 'Downloaded · added to library'
                    : 'Downloaded'
                : (job.error ?? job.state)}
        </YomuText>
        {needsAnotherCopy && job.sourcePageUrl ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/comic/[id]',
                params: { id: job.comicId, url: job.sourcePageUrl! },
              })
            }
          >
            <YomuText variant="caption" style={{ color: colors.moss }}>
              Choose another copy →
            </YomuText>
          </Pressable>
        ) : null}
        {job.state === 'completed' &&
        job.readable === false &&
        /password|encrypted/i.test(job.error ?? '') ? (
          <Pressable onPress={onPassword}>
            <YomuText variant="caption" style={{ color: colors.moss }}>
              Enter archive password →
            </YomuText>
          </Pressable>
        ) : null}
        {job.state === 'completed' && job.readable === false ? (
          <>
            <YomuText variant="caption" muted>
              Your file is saved on this device. {job.error}
            </YomuText>
            <Pressable
              onPress={onTryReading}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <YomuText variant="caption" style={{ color: colors.moss }}>
                Try opening saved file →
              </YomuText>
            </Pressable>
          </>
        ) : null}
        {active ? (
          <SegmentedProgress
            progress={job.progress}
            label="Download progress"
          />
        ) : null}
      </View>
      <View
        style={[
          styles.stateIcon,
          {
            backgroundColor:
              job.state === 'failed' ? `${colors.danger}20` : colors.mossSoft,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={18}
          color={job.state === 'failed' ? colors.danger : colors.moss}
        />
      </View>
      {active ? (
        <Pressable
          accessibilityLabel="Cancel download"
          onPress={onCancel}
          style={styles.action}
        >
          <Ionicons
            name="close-outline"
            size={21}
            color={colors.secondaryInk}
          />
        </Pressable>
      ) : job.state === 'failed' || job.state === 'cancelled' ? (
        needsAnotherCopy ? null : (
          <Pressable
            accessibilityLabel="Retry download"
            onPress={onRetry}
            style={styles.action}
          >
            <Ionicons name="refresh" size={19} color={colors.ink} />
          </Pressable>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 32, gap: 16 },
  intro: { paddingTop: 8, gap: 5 },
  wifi: {
    borderRadius: 4,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  wifiIcon: {
    width: 43,
    height: 43,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jobs: { gap: 11 },
  job: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 3,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  jobCopy: { flex: 1, gap: 4 },
  stateIcon: {
    width: 35,
    height: 35,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: { height: 3, borderRadius: 2, overflow: 'hidden', marginTop: 4 },
  fill: { height: 3, borderRadius: 2 },
});
