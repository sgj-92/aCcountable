import { describe, expect, it } from '@jest/globals';

import { describeReminder, normaliseDays, triggersFor, validTime } from '../coach-reminder-logic';

describe('coach check-in reminders', () => {
  it('describes the days in plain words', () => {
    expect(describeReminder({ time: '20:30', days: [1, 2, 3, 4, 5, 6, 7] })).toBe('Every day at 20:30');
    expect(describeReminder({ time: '18:00', days: [5, 4, 3, 2, 1] })).toBe('Weekdays at 18:00');
    expect(describeReminder({ time: '10:00', days: [7, 6] })).toBe('Weekends at 10:00');
    expect(describeReminder({ time: '13:00', days: [1, 3, 5] })).toBe('Mon, Wed, Fri at 13:00');
  });

  it('fires daily for every day, otherwise weekly on each day (Sunday = 1)', () => {
    expect(triggersFor({ time: '20:30', days: [1, 2, 3, 4, 5, 6, 7] })).toEqual([{ hour: 20, minute: 30 }]);
    expect(triggersFor({ time: '07:05', days: [1, 7] })).toEqual([
      { hour: 7, minute: 5, weekday: 2 },
      { hour: 7, minute: 5, weekday: 1 },
    ]);
    expect(triggersFor({ time: '25:00', days: [1] })).toEqual([]);
    expect(triggersFor({ time: '20:00', days: [] })).toEqual([]);
  });

  it('checks times and tidies days', () => {
    expect(validTime('09:30')).toBe(true);
    expect(validTime('9:30')).toBe(false);
    expect(validTime('24:00')).toBe(false);
    expect(normaliseDays([3, 1, 3, 9, 0, 2.5])).toEqual([1, 3]);
  });
});
