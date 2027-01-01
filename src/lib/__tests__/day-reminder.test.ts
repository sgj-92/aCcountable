import { describe, expect, it, jest } from '@jest/globals';

import { reminderAt } from '../day-reminder';

jest.mock('expo-notifications', () => ({}));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: () => Promise.resolve(null), setItem: () => Promise.resolve() }));

describe('check-in reminder time', () => {
  it('a morning time goes off the next morning', () => {
    const at = reminderAt('2027-01-01', '09:30');
    expect([at.getDate(), at.getHours(), at.getMinutes()]).toEqual([2, 9, 30]);
  });
  it('an evening time goes off that evening', () => {
    const at = reminderAt('2027-01-01', '20:30');
    expect([at.getDate(), at.getHours(), at.getMinutes()]).toEqual([1, 20, 30]);
  });
});
