import { describe, expect, it } from '@jest/globals';

import {
  coachBlocks,
  matchLogged,
  phaseFor,
  planEnd,
  planProgress,
  planWeek,
  sessionState,
  touchesDraft,
  weekStrip,
  weekDays,
  type PlanSession,
} from '../training-plan-logic';

const plan = {
  start_date: '2026-12-23',
  weeks: 12,
  phases: [
    { name: 'Base', weeks: 4 },
    { name: 'Build', weeks: 4 },
    { name: 'Peak', weeks: 4 },
  ],
};

const session = (over: Partial<PlanSession>): PlanSession => ({
  id: 's1',
  plan_id: 'p1',
  date: '2026-12-24',
  position: 0,
  activity: 'padel',
  title: 'Padel: net play',
  duration_min: 90,
  intensity: 'moderate',
  focus: '',
  exercises: [],
  done_exercises: [],
  status: 'planned',
  session_id: null,
  note: null,
  ...over,
});

describe('matchLogged', () => {
  it('ticks off a planned session with training of the same kind that day, each logged session once', () => {
    const planned = [
      session({ id: 'a', date: '2026-12-24', activity: 'padel' }),
      session({ id: 'b', date: '2026-12-24', activity: 'tennis' }),
      session({ id: 'c', date: '2026-12-25', activity: 'strength' }),
      session({ id: 'd', date: '2026-12-28', activity: 'run' }),
    ];
    const logged = [
      { id: 'l1', date: '2026-12-24', activity: 'sport' as const },
      { id: 'l2', date: '2026-12-25', activity: 'hiit' as const },
      { id: 'l3', date: '2026-12-28', activity: 'run' as const },
    ];
    expect(matchLogged(planned, logged, '2026-12-27')).toEqual([
      { planId: 'a', sessionId: 'l1' },
      { planId: 'c', sessionId: 'l2' },
    ]);
  });

  it('leaves sessions already marked, linked or of another kind alone', () => {
    const planned = [
      session({ id: 'a', status: 'skipped' }),
      session({ id: 'b', session_id: 'l9' }),
      session({ id: 'c', activity: 'yoga' }),
    ];
    expect(matchLogged(planned, [{ id: 'l1', date: '2026-12-24', activity: 'padel' }], '2026-12-24')).toEqual([]);
  });
});

describe('plan weeks', () => {
  it('counts weeks Monday to Sunday from the start', () => {
    expect(planWeek(plan, '2026-12-23')).toBe(1);
    expect(planWeek(plan, '2026-12-27')).toBe(1);
    expect(planWeek(plan, '2026-12-28')).toBe(2);
    expect(planWeek(plan, '2026-12-20')).toBe(0);
    expect(planEnd(plan)).toBe('2027-03-14');
  });

  it('finds the phase for a week', () => {
    expect(phaseFor(plan, 1)?.name).toBe('Base');
    expect(phaseFor(plan, 5)?.name).toBe('Build');
    expect(phaseFor(plan, 12)?.name).toBe('Peak');
    expect(phaseFor(plan, 13)).toBeNull();
  });

  it('lays a week out day by day, sessions in order', () => {
    const days = weekDays(plan, [session({ id: 'x', position: 1, title: 'Mobility' }), session({ id: 'y' })], 1);
    expect(days.map((d) => d.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
    expect(days[3].sessions.map((s) => s.id)).toEqual(['y', 'x']);
  });
});

describe('session state and progress', () => {
  it('calls past planned sessions missed', () => {
    expect(sessionState({ status: 'planned', date: '2026-12-24' }, '2026-12-25')).toBe('missed');
    expect(sessionState({ status: 'planned', date: '2026-12-25' }, '2026-12-25')).toBe('today');
    expect(sessionState({ status: 'swapped', date: '2026-12-24' }, '2026-12-25')).toBe('swapped');
  });

  it('counts done (or swapped) of those due so far', () => {
    const p = planProgress(
      [
        { status: 'done', date: '2026-12-24' },
        { status: 'swapped', date: '2026-12-25' },
        { status: 'skipped', date: '2026-12-26' },
        { status: 'planned', date: '2026-12-30' },
      ],
      '2026-12-27',
    );
    expect(p).toEqual({ done: 2, due: 3, total: 4 });
  });
});

describe('coachBlocks', () => {
  it('reads paragraphs, bullets and bold', () => {
    expect(coachBlocks('Here’s the plan:\n\n- **Mon** strength\n2. Padel\n## Week 1')).toEqual([
      { bullet: false, parts: [{ text: 'Here’s the plan:', bold: false }] },
      { bullet: true, parts: [{ text: 'Mon', bold: true }, { text: ' strength', bold: false }] },
      { bullet: true, parts: [{ text: 'Padel', bold: false }] },
      { bullet: false, parts: [{ text: 'Week 1', bold: false }] },
    ]);
  });
});

describe('touchesDraft', () => {
  it('spots changes to the draft plan', () => {
    expect(touchesDraft([{ kind: 'draft', text: 'Draft plan: Padel + fat loss · 12 weeks from Mon 4 Jan' }])).toBe(true);
    expect(touchesDraft([{ kind: 'add', text: 'Added Mobility on Tue 5 Jan (draft)' }])).toBe(true);
    expect(touchesDraft([{ kind: 'update', text: 'Moved Padel to Thu 7 Jan' }])).toBe(false);
    expect(touchesDraft([{ kind: 'plan', text: 'Started: Padel + fat loss' }])).toBe(false);
    expect(touchesDraft(null)).toBe(false);
  });
});

describe('weekStrip', () => {
  it('marks each day of the week by how its sessions stand', () => {
    const s = (date: string, status: PlanSession['status']) => ({ date, status });
    const days = weekStrip(
      [s('2026-12-14', 'done'), s('2026-12-15', 'planned'), s('2026-12-16', 'planned'), s('2026-12-17', 'skipped'), s('2026-12-19', 'done'), s('2026-12-19', 'swapped')],
      '2026-12-17',
      '2026-12-16',
    );
    expect(days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(days.map((d) => d.mark)).toEqual(['done', 'missed', 'planned', 'skipped', 'rest', 'done', 'rest']);
    expect(days[5].count).toBe(2);
  });
});
