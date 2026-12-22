export function comicGrid(width: number, fontScale = 1) {
  const padding = 14;
  const gap = 10;
  const minimumWidth = fontScale > 1.25 ? 140 : 98;
  const columns = Math.max(
    1,
    Math.min(6, Math.floor((width - padding * 2 + gap) / (minimumWidth + gap))),
  );
  return {
    columns,
    gap,
    padding,
    cardWidth: (width - padding * 2 - gap * (columns - 1)) / columns,
  };
}

export function clampProgress(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function pageAtProgress(value: number, pageCount: number) {
  return Math.round(clampProgress(value) * Math.max(0, pageCount - 1));
}
