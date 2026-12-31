import { describe, expect, it, jest } from '@jest/globals';

import { buildJourney, dayTone, doneTraining, journeySummary, missedOn, replyTarget, reviewLine, todayIndex, type JourneyInput, type JourneyItem } from '../journey-logic';
import { rowsToInput } from '../journey-rows';

// Program days come through program-logic, which reaches the database module.
jest.mock('../supabase', () => ({ supabase: {} }));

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
    expect(dayTone({ reviews: [], food: 'off', effort: 'mostly' })).toBe('mixed');
    expect(dayTone({ reviews: [], food: 'on', effort: 'off' })).toBe('mixed');
    expect(dayTone({ reviews: [], food: null, effort: null })).toBeNull();
  });

  it('sums up the journey so far', () => {
    const input = { ...base, weighIns: [{ date: '2026-12-01', weight: 95 }, { date: '2026-12-30', weight: 91.5 }] };
    expect(journeySummary(input, buildJourney(input))).toEqual({ days: 30, first: 95, now: 91.5, change: -3.5 });
  });

  it('keeps training that didn’t happen on the day, as missed', () => {
    const [day] = buildJourney({
      today: '2026-12-30',
      weighIns: [],
      training: [
        { date: '2026-12-28', label: 'Run', minutes: 40, intensity: 'moderate', missed: true },
        { date: '2026-12-28', label: 'Padel', minutes: 60, intensity: 'hard' },
      ],
      checkins: [],
      reviews: [],
      eaten: {},
      targets: {},
      closed: [],
      dayTypes: {},
      plan: null,
    }).filter((i) => i.kind === 'day' && i.day.date === '2026-12-28') as Extract<JourneyItem, { kind: 'day' }>[];
    expect(doneTraining(day.day).map((t) => t.label)).toEqual(['Padel']);
    expect(missedOn(day.day)).toEqual(['Run']);
  });

  it('turns rows from the tables (or the coach function) into the road', () => {
    const input = rowsToInput(
      {
        weighIns: [{ date: '2026-12-01', weight_kg: 90 }],
        sessions: [
          { id: 's1', date: '2026-12-02', activity: 'run', whoop_activity: null, duration_min: 30, actual_duration_min: 35, intensity: 'easy' },
          { id: 's2', date: '2026-12-03', activity: 'strength', whoop_activity: null, duration_min: 45, actual_duration_min: null, intensity: 'moderate', missed: true },
        ],
        workouts: [{ session_id: 's1', title: 'Tempo run' }],
        checkins: [{ date: '2026-12-02', eating: 'on', effort: 'bogus' }],
        reviews: [],
        eaten: { '2026-12-02': 2100 },
        targets: [{ date: '2026-12-02', kcal: 2200 }],
        closed: [{ date: '2026-12-02' }],
        plan: null,
        planSessions: [],
        program: null,
        dayTypes: [{ id: 'a', name: 'Long run' }],
        assignments: { '2026-12-02': ['a', 'gone'] },
      },
      '2026-12-30',
    );
    expect(input.training).toEqual([
      { date: '2026-12-02', label: 'Tempo run', minutes: 35, intensity: 'easy' },
      { date: '2026-12-03', label: expect.any(String), minutes: 45, intensity: 'moderate', missed: true },
    ]);
    expect(input.checkins).toEqual([{ date: '2026-12-02', food: 'on', effort: null }]);
    expect(input.dayTypes).toEqual({ '2026-12-02': ['Long run'] });
    expect(input.targets).toEqual({ '2026-12-02': 2200 });
    expect(input.closed).toEqual(['2026-12-02']);
  });

  it('is amber for a mixed day, red only when everything was off, and skips verdict-less comments', () => {
    const r = (food: 'on' | 'mostly' | 'off' | null, effort: 'on' | 'mostly' | 'off' | null) => dayTone({ reviews: [], food, effort });
    expect(r('mostly', 'off')).toBe('mixed');
    expect(r('on', 'off')).toBe('mixed');
    expect(r('off', 'off')).toBe('off');
    expect(r('off', null)).toBe('off');
    expect(r('on', 'on')).toBe('good');
    expect(dayTone({ reviews: [{ verdict: 'great', coach: 'Sam', comment: null }, { verdict: null, coach: 'Sam', comment: 'Nice' }], food: 'off', effort: 'off' })).toBe('good');
    expect(dayTone({ reviews: [{ verdict: null, coach: 'Sam', comment: 'Nice' }], food: 'mostly', effort: 'off' })).toBe('mixed');
  });

  it('puts messages about a day under it, from whichever side is reading, and knows whom to reply to', () => {
    const rows = {
      weighIns: [],
      sessions: [],
      workouts: [],
      checkins: [],
      reviews: [{ date: '2026-12-29', verdict: null, coach_name: 'Jay Coach', comment: 'Drink more water', coach_id: 'jay' }],
      messages: [
        { coach_id: 'jay', sender: 'coach' as const, body: 'How was it?', context: { type: 'day', date: '2026-12-29' }, created_at: '2026-12-29T21:00:00Z' },
        { coach_id: 'jay', sender: 'client' as const, body: 'Will do!', context: { type: 'day', date: '2026-12-29' }, created_at: '2026-12-29T20:00:00Z' },
        { coach_id: 'jay', sender: 'client' as const, body: 'About a meal', context: { type: 'meal', date: '2026-12-29' }, created_at: '2026-12-29T20:30:00Z' },
        { coach_id: 'jay', sender: 'client' as const, body: 'Too early', context: { type: 'day', date: '2026-12-01' }, created_at: '2026-12-01T20:30:00Z' },
      ],
      eaten: {},
      targets: [],
      closed: [],
      plan: null,
      planSessions: [],
      program: null,
      dayTypes: [],
      assignments: {},
    };
    const dayOf = (input: JourneyInput) =>
      (buildJourney(input).find((i) => i.kind === 'day' && i.day.date === '2026-12-29') as Extract<JourneyItem, { kind: 'day' }>).day;

    const mine = dayOf(rowsToInput(rows, '2026-12-30', '2026-12-10'));
    expect(mine.messages).toEqual([
      { mine: true, who: 'Jay Coach', text: 'Will do!', coachId: 'jay' },
      { mine: false, who: 'Jay Coach', text: 'How was it?', coachId: 'jay' },
    ]);
    expect(replyTarget(mine)).toEqual({ id: 'jay', name: 'Jay Coach' });

    const coach = dayOf(rowsToInput(rows, '2026-12-30', '2026-12-10', { as: 'coach', clientName: 'Sam' }));
    expect(coach.messages.map((m) => [m.mine, m.who])).toEqual([
      [false, 'Sam'],
      [true, 'Sam'],
    ]);
    expect(dayOf(rowsToInput({ ...rows, messages: [] }, '2026-12-30')).messages).toEqual([]);
    expect(replyTarget(dayOf(rowsToInput({ ...rows, messages: [] }, '2026-12-30')))).toEqual({ id: 'jay', name: 'Jay Coach' });
  });

  it('describes the coach’s line with whether expectations were met', () => {
    expect(reviewLine({ coach: 'Jay Coach', verdict: 'great', met: 'yes' })).toBe('Jay: Great day · expectations met');
    expect(reviewLine({ coach: null, verdict: null, met: 'partly' })).toBe('Coach: Expectations partly met');
    expect(reviewLine({ coach: 'Jay', verdict: null, met: null })).toBe('Jay: Commented');
  });
});
