import { describe, expect, it } from '@jest/globals';

import { AWAY_RESTART_MS, CHECK_EVERY_MS, shouldCheck, shouldRestartOnReturn } from '../update-policy';

describe('app updates', () => {
  it('checks on opening, then at most every 15 minutes', () => {
    expect(shouldCheck(null, 1000)).toBe(true);
    expect(shouldCheck(0, CHECK_EVERY_MS - 1)).toBe(false);
    expect(shouldCheck(0, CHECK_EVERY_MS)).toBe(true);
  });

  it('restarts on return only with an update ready and after a while away', () => {
    expect(shouldRestartOnReturn(true, AWAY_RESTART_MS)).toBe(true);
    expect(shouldRestartOnReturn(true, 30_000)).toBe(false);
    expect(shouldRestartOnReturn(false, AWAY_RESTART_MS * 10)).toBe(false);
    expect(shouldRestartOnReturn(true, null)).toBe(false);
  });
});
