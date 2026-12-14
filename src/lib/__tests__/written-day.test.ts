import { describe, expect, it } from '@jest/globals';

import { splitWrittenDay } from '../written-day';

describe('splitWrittenDay', () => {
  it('keeps the day exactly as written when no times are given', () => {
    const text = 'Meal 1: 3 eggs, toast and butter\nLunch: fish and chips\n\nSnacks: 2 muffins';
    expect(splitWrittenDay(text)).toEqual({ note: text, timed: [] });
  });

  it('puts lines that start with a time on the timeline, whole', () => {
    const out = splitWrittenDay('Breakfast: porridge\n13:00 chicken wrap, apple\n- 7:15pm – steak & chips\nTea later');
    expect(out.timed).toEqual([
      { minutes: 780, text: 'chicken wrap, apple' },
      { minutes: 1155, text: 'steak & chips' },
    ]);
    expect(out.note).toBe('Breakfast: porridge\nTea later');
  });

  it('doesn’t mistake amounts for times, and tidies blank lines', () => {
    const out = splitWrittenDay('\n2 eggs\n\n\n\n3 rice cakes\n08:30\n');
    expect(out.timed).toEqual([]);
    expect(out.note).toBe('2 eggs\n\n3 rice cakes\n08:30');
  });
});
