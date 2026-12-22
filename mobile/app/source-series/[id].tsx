import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type {
  LibraryItem,
  SourceSeries,
  SourceSeriesIssue,
} from '@/domain/models';
import { libraryCoverUri } from '@/domain/libraryView';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { getComicsSource } from '@/services/getComics/GetComicsSource';
import { useAppStore } from '@/state/appStore';
import { useYomuTheme } from '@/theme/theme';
import { Cover } from '@/components/Cover';
import { comicGrid } from '@/theme/layout';
import { ComicCard } from '@/components/ComicCard';
import { EmptyState } from '@/components/EmptyState';
import { InkButton } from '@/components/InkButton';
import { YomuText } from '@/components/YomuText';

export default function SourceSeriesScreen() {
  const { colors } = useYomuTheme();
  const { width, fontScale } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const [series, setSeries] = useState<SourceSeries>();
  const [issues, setIssues] = useState<SourceSeriesIssue[]>([]);
  const [owned, setOwned] = useState<LibraryItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const discoveredOnce = useRef(false);
  const { columns, gap: gutter, cardWidth } = comicGrid(width, fontScale);

  const load = useCallback(async () => {
    const [result, libraryItems] = await Promise.all([
      libraryRepository.getSourceSeries(id),
      libraryRepository.listItems(),
    ]);
    if (!result) {
      setError('This series is no longer available.');
      return;
    }
    setSeries(result.series);
    setIssues(result.issues);
    setOwned(libraryItems);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const toggleBookmark = async () => {
    if (!series) return;
    const updated = await libraryRepository.setSourceSeriesBookmarked(
      series.id,
      !series.bookmarkedAt,
    );
    setSeries(updated);
    refreshLibrary();
  };

  const refreshRun = async () => {
    if (!series) return;
    setRefreshing(true);
    setError(undefined);
    try {
      const discovered = await getComicsSource.discoverSeries(
        series.sourceKey,
        series.name,
      );
      if (discovered) await libraryRepository.saveSourceSeries(discovered);
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not refresh this run.',
      );
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!series || discoveredOnce.current) return;
    discoveredOnce.current = true;
    void refreshRun();
  }, [series?.id]);

  if (!series && !error)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.moss} />
        <YomuText muted>Opening the series…</YomuText>
      </View>
    );
  if (!series)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <YomuText variant="title">Series unavailable</YomuText>
        <YomuText muted>{error}</YomuText>
        <InkButton label="Go back" onPress={() => router.back()} />
      </View>
    );
  const ownedCount = issues.filter((issue) =>
    owned.some((item) => item.sourceId === issue.id),
  ).length;
  const firstOwned = owned.find((item) =>
    issues.some((issue) => issue.id === item.sourceId),
  );

  const header = (
    <View style={styles.header}>
      <View style={styles.nav}>
        <Pressable
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={[styles.roundButton, { backgroundColor: colors.elevated }]}
        >
          <Ionicons name="arrow-back" size={21} color={colors.ink} />
        </Pressable>
        <YomuText variant="caption" muted>
          SERIES
        </YomuText>
        <Pressable
          accessibilityLabel={
            series.bookmarkedAt ? 'Remove bookmark' : 'Bookmark series'
          }
          onPress={() => void toggleBookmark()}
          style={[
            styles.roundButton,
            {
              backgroundColor: series.bookmarkedAt
                ? colors.mossSoft
                : colors.elevated,
            },
          ]}
        >
          <Ionicons
            name={series.bookmarkedAt ? 'bookmark' : 'bookmark-outline'}
            size={21}
            color={series.bookmarkedAt ? colors.persimmon : colors.ink}
          />
        </Pressable>
      </View>
      <View style={styles.hero}>
        <Cover
          uri={firstOwned ? libraryCoverUri(firstOwned) : series.coverUrl}
          width={132}
          radius={6}
        />
        <View style={styles.heroCopy}>
          <YomuText
            variant="caption"
            style={{ color: colors.persimmon, letterSpacing: 1.4 }}
          >
            {series.publisher.toUpperCase()}
            {series.startYear ? ` · ${series.startYear}` : ''}
          </YomuText>
          <YomuText variant="hero" style={{ fontSize: 24, lineHeight: 31 }}>
            {series.name}
          </YomuText>
          <YomuText muted>
            {issues.length} {issues.length === 1 ? 'issue' : 'issues'} ·{' '}
            {ownedCount} owned
          </YomuText>
          <View style={styles.heroActions}>
            <InkButton
              label={series.bookmarkedAt ? 'Bookmarked' : 'Bookmark'}
              icon={series.bookmarkedAt ? 'bookmark' : 'bookmark-outline'}
              kind={series.bookmarkedAt ? 'soft' : 'filled'}
              onPress={() => void toggleBookmark()}
            />
            {series.localSeriesId && ownedCount ? (
              <InkButton
                label="Library progress"
                icon="stats-chart-outline"
                kind="ghost"
                onPress={() =>
                  router.push({
                    pathname: '/series/[id]',
                    params: { id: series.localSeriesId! },
                  })
                }
              />
            ) : null}
          </View>
        </View>
      </View>
      {error ? (
        <YomuText variant="caption" style={{ color: colors.danger }}>
          {error}
        </YomuText>
      ) : null}
      <YomuText variant="title" style={{ fontSize: 18 }}>
        Issues
      </YomuText>
    </View>
  );

  return (
    <FlatList
      key={columns}
      data={issues}
      numColumns={columns}
      keyExtractor={(item) => item.id}
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      columnWrapperStyle={columns > 1 ? { gap: gutter } : undefined}
      ItemSeparatorComponent={() => <View style={{ height: 28 }} />}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <EmptyState
          icon="albums-outline"
          title="No issues discovered yet"
          message="Pull down to search GetComics for this publication run."
        />
      }
      renderItem={({ item }) => {
        const local = owned.find((entry) => entry.sourceId === item.id);
        return (
          <View>
            <ComicCard
              comic={{
                ...item,
                coverUrl: local ? libraryCoverUri(local) : item.coverUrl,
              }}
              width={cardWidth}
              onPress={() =>
                router.push(
                  local
                    ? { pathname: '/reader/[id]', params: { id: local.id } }
                    : {
                        pathname: '/comic/[id]',
                        params: { id: item.id, url: item.sourceUrl },
                      },
                )
              }
            />
            {local ? (
              <View
                style={[styles.owned, { backgroundColor: colors.mossSoft }]}
              >
                <Ionicons name="checkmark" size={13} color={colors.moss} />
                <YomuText variant="caption" style={{ color: colors.moss }}>
                  Owned
                </YomuText>
              </View>
            ) : null}
          </View>
        );
      }}
      refreshControl={
        <RefreshControl
          tintColor={colors.moss}
          refreshing={refreshing}
          onRefresh={() => void refreshRun()}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 14, paddingBottom: 40 },
  header: { gap: 22, paddingTop: 12, paddingBottom: 26 },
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
  hero: { flexDirection: 'row', alignItems: 'flex-end', gap: 20 },
  heroCopy: { flex: 1, gap: 9 },
  heroActions: { gap: 5, alignItems: 'stretch' },
  owned: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 99,
    marginTop: 7,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    gap: 14,
  },
});
