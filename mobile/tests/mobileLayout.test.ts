import { describe, expect, it } from 'vitest';
import { clampProgress, comicGrid, pageAtProgress } from '../src/theme/layout';

describe('compact mobile layout', () => {
  it('fits three covers on a phone and expands on a tablet', () => {
    expect(comicGrid(360).columns).toBe(3);
    expect(comicGrid(800).columns).toBe(6);
    for (const width of [280, 320, 360, 412, 600, 800, 1200]) {
      const { columns, cardWidth, gap, padding } = comicGrid(width);
      expect(cardWidth).toBeGreaterThan(0);
      expect(
        cardWidth * columns + gap * (columns - 1) + padding * 2,
      ).toBeCloseTo(width);
    }
  });

  it('gives scaled text more room rather than shrinking it', () => {
    expect(comicGrid(360, 1.5).columns).toBe(2);
    expect(comicGrid(280, 2).columns).toBe(1);
  });
});

describe('reader segmented page control', () => {
  it('maps endpoints, middle, and out-of-bounds drags to valid pages', () => {
    expect(pageAtProgress(0, 24)).toBe(0);
    expect(pageAtProgress(1, 24)).toBe(23);
    expect(pageAtProgress(0.5, 24)).toBe(12);
    expect(pageAtProgress(-2, 24)).toBe(0);
    expect(pageAtProgress(2, 24)).toBe(23);
    expect(pageAtProgress(NaN, 24)).toBe(0);
    expect(pageAtProgress(1, 1)).toBe(0);
    expect(pageAtProgress(1, 0)).toBe(0);
  });

  it('clamps invalid or unknown transfer progress', () => {
    expect(clampProgress(NaN)).toBe(0);
    expect(clampProgress(Infinity)).toBe(0);
    expect(clampProgress(-1)).toBe(0);
    expect(clampProgress(3)).toBe(1);
  });
});
