import { describe, expect, it } from '@jest/globals';

import { threadTitle } from '../../../supabase/functions/training-coach/plan';
import { chatWhen } from '../dates';

describe('coach chats', () => {
  it('names a chat after its first message, cut at a word', () => {
    expect(threadTitle('  I missed   today’s session ')).toBe('I missed today’s session');
    expect(threadTitle('')).toBe('New chat');
    const long = 'Help me plan 12 weeks to lose weight and get better at padel, with two gym sessions';
    const t = threadTitle(long);
    expect(t.endsWith('…')).toBe(true);
    expect(t.length).toBeLessThanOrEqual(61);
    expect(t).toBe('Help me plan 12 weeks to lose weight and get better at padel…');
  });

  it('says when a chat was last written in', () => {
    const now = new Date(2026, 11, 22, 15, 0);
    expect(chatWhen(new Date(2026, 11, 21, 9, 0).toISOString(), now)).toBe('Yesterday');
    expect(chatWhen(new Date(2026, 11, 22, 9, 5).toISOString(), now)).toMatch(/09:05|9:05/);
    expect(chatWhen(new Date(2026, 11, 18, 9, 0).toISOString(), now)).toMatch(/Friday/);
    expect(chatWhen(new Date(2026, 10, 2, 9, 0).toISOString(), now)).toMatch(/2/);
    expect(chatWhen(new Date(2025, 10, 2, 9, 0).toISOString(), now)).toMatch(/2025/);
  });
});
