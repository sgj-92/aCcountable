import { describe, expect, it, jest } from '@jest/globals';

import { hasContent, normaliseCheckin } from '../checkins';

jest.mock('../supabase', () => ({ supabase: {} }));
jest.mock('../coach', () => ({ call: jest.fn() }));

describe('simple check-ins', () => {
  it('reads rows safely', () => {
    const c = normaliseCheckin({ date: '2026-12-26', eating: 'on', eating_note: 'Oats', rest: true, training_note: '', updated_at: 'x' });
    expect(c).toEqual({ date: '2026-12-26', eating: 'on', eating_note: 'Oats', rest: true, training_note: null, updated_at: 'x' });
    expect(normaliseCheckin({ date: '2026-12-26', eating: 'great' }).eating).toBeNull();
  });

  it('knows an empty check-in', () => {
    expect(hasContent(null)).toBe(false);
    expect(hasContent(normaliseCheckin({ date: 'd' }))).toBe(false);
    expect(hasContent(normaliseCheckin({ date: 'd', rest: true }))).toBe(true);
  });
});
