import { describe, expect, it } from '@jest/globals';

import { cardHeight, layoutJourney, roadPositions } from '../journey-layout';
import { buildJourney, type JourneyItem } from '../journey-logic';

const items: JourneyItem[] = buildJourney({
  today: '2026-12-30',
  weighIns: Array.from({ length: 30 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, weight: 95 - i * 0.1 })),
  training: [],
  checkins: [{ date: '2026-12-20', food: 'on', effort: 'mostly' }],
  reviews: [{ date: '2026-12-20', verdict: 'great', coach: 'Sam', comment: null }],
  eaten: {},
  targets: {},
  closed: [],
  dayTypes: {},
  plan: null,
});

describe('journey road layout', () => {
  it('mixes sections and spreads stops across the width, never dead centre', () => {
    const pos = roadPositions(80, 42);
    expect(new Set(pos.map((p) => p.section)).size).toBeGreaterThanOrEqual(4);
    expect(pos.every((p) => Math.abs(p.p) >= 0.12 && Math.abs(p.p) <= 1)).toBe(true);
    const bands = new Set(pos.map((p) => Math.round(p.p * 2)));
    expect(bands.size).toBeGreaterThanOrEqual(4);
    expect(roadPositions(80, 42)).toEqual(pos);
  });

  it('stacks rows of varying heights and keeps every card off the road', () => {
    for (const width of [360, 393, 720]) {
      const layout = layoutJourney(items, width);
      expect(layout).toHaveLength(items.length);
      expect(new Set(layout.map((l) => l.height)).size).toBeGreaterThan(1);
      layout.forEach((l, i) => {
        if (i) expect(l.offset).toBe(layout[i - 1].offset + layout[i - 1].height);
        expect(l.card.left).toBeGreaterThanOrEqual(14);
        expect(l.card.left + l.card.width).toBeLessThanOrEqual(width - 14 + 0.5);
        // The marker is never under its own card.
        const overMarker = l.x > l.card.left - 18 && l.x < l.card.left + l.card.width + 18;
        expect(overMarker).toBe(false);
      });
    }
  });

  it('opens a day across the width under its stop, and keeps the rest in step', () => {
    const at = items.findIndex((i) => i.kind === 'day' && i.day.date === '2026-12-20');
    const key = items[at].key;
    const closed = layoutJourney(items, 393);
    const open = layoutJourney(items, 393, (k) => k === key);
    expect(cardHeight(items[at], true)).toBeGreaterThan(cardHeight(items[at]));
    expect(open[at].height).toBeGreaterThan(closed[at].height);
    // Its card sits below the stop, across the screen.
    expect(open[at].card.top).toBeGreaterThan(open[at].y);
    expect(open[at].card.width).toBeGreaterThan(300);
    // Rows after it move down by exactly the extra height.
    const extra = open[at].height - closed[at].height;
    expect(open[at + 1].offset).toBe(closed[at + 1].offset + extra);
    open.forEach((l, i) => i && expect(l.offset).toBe(open[i - 1].offset + open[i - 1].height));
  });
});
