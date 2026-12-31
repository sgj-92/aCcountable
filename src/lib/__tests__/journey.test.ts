import { describe, expect, it } from '@jest/globals';

import { buildJourney, dayTone, journeySummary, roadPoints, todayIndex, type JourneyInput } from '../journey-logic';

const base: JourneyInput = {
  today: '2026-12-30',
  weighIns: [],
  training: [],
  checkins: [],
  reviews: [],
  eaten: {},
  targets: {},
  closed: [],
  dayTypes: {},
  plan: null,
};

describe('journey', () => {
  it('shows past days with something on them, and always today', () => {
    const items = buildJourney({
      ...base,
      weighIns: [
        { date: '2026-12-26', weight: 90 },
        { date: '2026-12-29', weight: 89.4 },
      ],
      training: [{ date: '2026-12-27', label: 'Padel', minutes: 90, intensity: 'hard' }],
    });
    const days = items.filter((i) => i.kind === 'day').map((i) => (i.kind === 'day' ? i.day.date : ''));
    expect(days).toEqual(['2026-12-26', '2026-12-27', '2026-12-29', '2026-12-30']);
    const d29 = items.find((i) => i.kind === 'day' && i.day.date === '2026-12-29');
    expect(d29?.kind === 'day' && d29.day.weightChange).toBe(-0.6);
    expect(items[0]).toMatchObject({ kind: 'start', date: '2026-12-26', weight: 90 });
    expect(items[todayIndex(items)]).toMatchObject({ kind: 'day', key: '2026-12-30' });
  });

  it('marks months, weight milestones, plan phases and the finish', () => {
    const items = buildJourney({
      ...base,
      today: '2027-01-02',
      weighIns: [
        { date: '2026-12-20', weight: 92 },
        { date: '2027-01-01', weight: 89.9 },
      ],
      plan: {
        name: 'Spring block',
        start_date: '2027-01-04',
        weeks: 2,
        phases: [
          { name: 'Base', weeks: 1 },
          { name: 'Build', weeks: 1, focus: 'Intervals' },
        ],
        sessions: [
          { date: '2027-01-05', id: 's1', label: 'Easy run', minutes: 40, intensity: 'easy', status: 'planned' },
          { date: '2027-01-12', id: 's2', label: 'Intervals', minutes: 50, intensity: 'hard', status: 'planned' },
        ],
      },
    });
    const kinds = items.map((i) => `${i.kind}:${i.key.replace(/^[a-z]+-/, '')}`);
    expect(kinds).toEqual([
      'start:2026-12-20',
      'day:2026-12-20',
      'month:2027-01',
      'day:2027-01-01',
      'milestone:2027-01-01',
      'day:2027-01-02',
      'phase:2027-01-04',
      'day:2027-01-05',
      'phase:2027-01-11',
      'day:2027-01-12',
      'finish:2027-01-17',
    ]);
    const s2 = items.find((i) => i.key === '2027-01-12');
    expect(s2?.kind === 'day' && s2.day.phase).toEqual({ name: 'Build', focus: 'Intervals', week: 2 });
  });

  it('shows days a program plans only a few weeks ahead', () => {
    const items = buildJourney({ ...base, dayTypes: { '2027-01-05': ['Padel day'], '2027-03-01': ['Rest day'] } });
    expect(items.map((i) => i.key)).toEqual(['start-2026-12-30', '2026-12-30', 'month-2027-01', '2027-01-05']);
  });

  it('colours a day by the coach first, then your own rating', () => {
    expect(dayTone({ reviews: [{ verdict: 'mixed', coach: 'Sam', comment: null }], food: 'on', effort: 'on' })).toBe('mixed');
    expect(dayTone({ reviews: [], food: 'on', effort: 'on' })).toBe('good');
    expect(dayTone({ reviews: [], food: 'off', effort: 'mostly' })).toBe('off');
    expect(dayTone({ reviews: [], food: 'on', effort: 'off' })).toBe('mixed');
    expect(dayTone({ reviews: [], food: null, effort: null })).toBeNull();
  });

  it('sums up the journey so far', () => {
    const input = { ...base, weighIns: [{ date: '2026-12-01', weight: 95 }, { date: '2026-12-30', weight: 91.5 }] };
    expect(journeySummary(input, buildJourney(input))).toEqual({ days: 30, first: 95, now: 91.5, change: -3.5 });
  });

  it('draws the road out to the side and back to the centre', () => {
    const pts = roadPoints(400, 100, 1, 100, 0, 1, 4);
    expect(pts[0]).toEqual([200, 0]);
    expect(pts[2]).toEqual([300, 50]);
    expect(pts[4][0]).toBeCloseTo(200);
  });
});
