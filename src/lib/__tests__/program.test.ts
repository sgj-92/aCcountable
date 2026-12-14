import { describe, expect, it, jest } from '@jest/globals';

import type { DayType } from '../day-types';
import { DAY_TYPE_NOTE } from '../day-types';
import {
  blankProgram,
  datesToApply,
  datesToReapply,
  openDays,
  programAdjustments,
  programDayFor,
  resizeProgram,
  type Program,
} from '../program-logic';
import { balanceWeek } from '../weekly';

jest.mock('../supabase', () => ({ supabase: {} }));

// Mon 7 Dec 2026.
const START = '2026-12-07';

function program(days: string[][], weeks = 1, repeats = true, applied_through: string | null = null): Program {
  return { name: 'P', start_date: START, weeks, repeats, days, notes: null, applied_through };
}
const week = (...ids: string[]) => ids.map((id) => (id ? [id] : []));

const dt = (id: string, kcal: number, sessions: DayType['sessions'] = []): DayType => ({
  id,
  name: `${id} day`,
  position: 0,
  kcal,
  protein_g: 180,
  carbs_g: 200,
  fat_g: 60,
  sessions,
  meals: [],
  notes: null,
});
const strength = dt('Strength', 2300, [{ activity: 'strength', whoop_activity: null, duration_min: 60, intensity: 'moderate' }]);
const rest = dt('Rest', 2000);

describe('programDayFor', () => {
  const p = program([...week('a', 'b', '', '', '', '', 'g'), ...week('h', '', '', '', '', '', '')], 2);
  it('is null before the start', () => {
    expect(programDayFor(p, '2026-12-06')).toBeNull();
  });
  it('finds the week and weekday', () => {
    expect(programDayFor(p, START)).toMatchObject({ week: 1, weekday: 0, ids: ['a'], cycle: 1 });
    expect(programDayFor(p, '2026-12-13')).toMatchObject({ week: 1, weekday: 6, ids: ['g'] });
    expect(programDayFor(p, '2026-12-14')).toMatchObject({ week: 2, weekday: 0, ids: ['h'] });
  });
  it('repeats, or stops when it does not', () => {
    expect(programDayFor(p, '2026-12-21')).toMatchObject({ week: 1, cycle: 2, ids: ['a'] });
    expect(programDayFor({ ...p, repeats: false }, '2026-12-21')).toBeNull();
  });
});

describe('resizeProgram', () => {
  it('copies the last week into new weeks and trims when shorter', () => {
    const p = program(week('a', 'b', '', '', '', '', ''));
    const longer = resizeProgram(p, 3);
    expect(longer.days).toHaveLength(21);
    expect(longer.days[14]).toEqual(['a']);
    expect(resizeProgram(longer, 1).days).toHaveLength(7);
    expect(blankProgram('2026-12-10').start_date).toBe(START);
  });
});

describe('datesToApply', () => {
  const p = program(week('a', 'b', 'c', 'd', 'e', 'f', ''));
  it('fills a week ahead where nothing is set, skipping days that have a day type or nothing planned', () => {
    const out = datesToApply(p, { '2026-12-15': ['x'] }, '2026-12-14');
    expect(out.map((o) => o.date)).toEqual(['2026-12-14', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
    expect(out[0].ids).toEqual(['a']);
  });
  it('carries on after the last day applied, so a cleared day stays clear', () => {
    const out = datesToApply({ ...p, applied_through: '2026-12-17' }, {}, '2026-12-14');
    expect(out.map((o) => o.date)).toEqual(['2026-12-18', '2026-12-19']);
  });
  it('waits for the start', () => {
    expect(datesToApply({ ...p, start_date: '2026-12-28' }, {}, '2026-12-14')).toEqual([]);
  });
});

describe('datesToReapply', () => {
  it('moves upcoming days that still follow the old program, leaving ones you changed', () => {
    const old = program(week('a', 'a', 'a', '', '', '', ''), 1, true, '2026-12-16');
    const next = program(week('b', 'a', 'b', '', '', '', ''));
    const out = datesToReapply(old, next, { '2026-12-14': ['a'], '2026-12-15': ['a'], '2026-12-16': ['z'] }, '2026-12-14');
    expect(out).toEqual([{ date: '2026-12-14', ids: ['b'] }]);
  });
});

describe('programAdjustments', () => {
  const base = {
    planned: strength,
    assigned: strength,
    sessions: [{ activity: 'strength' as const, notes: DAY_TYPE_NOTE, actual_kcal: 400 }],
    trainingDelta: 0,
    balance: 0,
    eaten: 0,
    target: 2300,
    logged: false,
    finished: false,
    isToday: true,
    diaryOnly: false,
  };
  it('is empty when the day follows the program', () => {
    expect(programAdjustments(base)).toEqual([]);
  });
  it('names a different day type and the training it changed', () => {
    const out = programAdjustments({ ...base, assigned: rest, sessions: [] });
    expect(out[0]).toMatchObject({ kind: 'switched', text: 'Rest day instead of Strength day', kcal: -300 });
  });
  it('explains extra training, sessions still to do and the week balance', () => {
    const out = programAdjustments({
      ...base,
      sessions: [
        { activity: 'strength', notes: DAY_TYPE_NOTE, actual_kcal: null },
        { activity: 'padel', notes: null, actual_kcal: 600 },
      ],
      trainingDelta: 420,
      balance: -150,
    });
    expect(out.map((a) => a.text)).toEqual([
      '+420 kcal: Padel added',
      'Strength still to do today',
      '−150 kcal to balance the week',
    ]);
  });
  it('says how a finished day went', () => {
    const out = programAdjustments({ ...base, finished: true, isToday: false, logged: true, eaten: 2450 });
    expect(out).toEqual([{ kind: 'result', text: 'Ate 2,450 of 2,300 kcal (+150)' }]);
  });
  it('flags a day off the program', () => {
    expect(programAdjustments({ ...base, assigned: undefined, sessions: [] })[0].kind).toBe('off-program');
  });
});

describe('openDays', () => {
  const today = '2026-12-14';
  it('finds the latest open day and counts the rest', () => {
    const r = openDays({ today, closed: new Set(['2026-12-12']), dismissed: new Set(), since: '2026-12-09' });
    // Diary-only days still need closing, so the 11th counts as open.
    expect(r).toEqual({ latest: '2026-12-13', others: 3 });
  });
  it('skips dismissed days and nothing before `since`', () => {
    const r = openDays({ today, closed: new Set(), dismissed: new Set(['2026-12-13']), since: '2026-12-13' });
    expect(r).toEqual({ latest: null, others: 0 });
  });
});

describe('closing today', () => {
  it('counts a closed today as finished in the week balance', () => {
    const days = ['2026-12-14', '2026-12-15'].map((date) => ({ date, target: 2000, eaten: date === '2026-12-14' ? 1600 : 0, logged: date === '2026-12-14' }));
    const open = balanceWeek(days, '2026-12-14', { bmr: 1500, spread: true });
    expect(open.days[0].status).toBe('today');
    const closed = balanceWeek(days.map((d, i) => ({ ...d, closed: i === 0 })), '2026-12-14', { bmr: 1500, spread: true });
    expect(closed.days[0].status).toBe('past');
    expect(closed.days[1].adjustment).toBe(200);
  });
});
