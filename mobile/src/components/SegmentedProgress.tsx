import { useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { clampProgress } from '@/theme/layout';
import { useYomuTheme } from '@/theme/theme';

export function SegmentedProgress({
  progress,
  label = 'Progress',
  onSeek,
  step = 0.05,
  valueText,
}: {
  progress: number;
  label?: string;
  onSeek?: (progress: number) => void;
  step?: number;
  valueText?: string;
}) {
  const { colors } = useYomuTheme();
  const [width, setWidth] = useState(0);
  const [preview, setPreview] = useState<number>();
  const latest = useRef({ width, onSeek });
  latest.current = { width, onSeek };
  const startX = useRef(0);
  const pending = useRef(0);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => Boolean(latest.current.onSeek),
      onMoveShouldSetPanResponder: () => Boolean(latest.current.onSeek),
      onPanResponderGrant: (event) => {
        startX.current = event.nativeEvent.locationX;
        pending.current = clampProgress(
          startX.current / Math.max(1, latest.current.width),
        );
        setPreview(pending.current);
      },
      onPanResponderMove: (_, gesture) => {
        pending.current = clampProgress(
          (startX.current + gesture.dx) / Math.max(1, latest.current.width),
        );
        setPreview(pending.current);
      },
      onPanResponderRelease: () => {
        latest.current.onSeek?.(pending.current);
        setPreview(undefined);
      },
      onPanResponderTerminate: () => setPreview(undefined),
    }),
  ).current;
  const fraction = preview ?? clampProgress(progress);
  const count = Math.max(1, Math.floor(width / 6));

  return (
    <View
      {...(onSeek ? responder.panHandlers : {})}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.container, onSeek && styles.touch]}
      accessible
      accessibilityRole={onSeek ? 'adjustable' : 'progressbar'}
      accessibilityLabel={label}
      accessibilityValue={{
        min: 0,
        max: 100,
        now: Math.round(fraction * 100),
        text: valueText,
      }}
      accessibilityActions={
        onSeek ? [{ name: 'increment' }, { name: 'decrement' }] : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment')
          onSeek?.(clampProgress(progress + step));
        if (event.nativeEvent.actionName === 'decrement')
          onSeek?.(clampProgress(progress - step));
      }}
    >
      <View pointerEvents="none" style={styles.segments}>
        {Array.from({ length: count }, (_, index) => (
          <View
            key={index}
            style={[
              styles.segment,
              {
                backgroundColor:
                  (index + 1) / count <= fraction
                    ? colors.progress
                    : colors.progressTrack,
              },
            ]}
          />
        ))}
      </View>
      {onSeek ? (
        <View
          pointerEvents="none"
          style={[
            styles.cursor,
            { left: `${fraction * 100}%`, backgroundColor: colors.persimmon },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%', minHeight: 7, justifyContent: 'center' },
  touch: { minHeight: 44 },
  segments: { flexDirection: 'row', gap: 2, height: 7 },
  segment: { flex: 1 },
  cursor: { position: 'absolute', height: 15, width: 2, marginLeft: -1 },
});
