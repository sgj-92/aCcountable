import { describe, expect, it, jest } from '@jest/globals';

import { loadNicknames, nicknameOf, setNickname, withNickname } from '../nicknames';

const rows = [{ person_id: 'j', name: 'Jermaine' }];
const upserts: unknown[] = [];
jest.mock('../supabase', () => ({
  supabase: {
    from: () => ({
      select: () => Promise.resolve({ data: rows, error: null }),
      upsert: (row: unknown) => {
        upserts.push(row);
        return Promise.resolve({ error: null });
      },
      delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ error: null }) }) }),
    }),
  },
}));

describe('nicknames', () => {
  it('puts your name for someone in place of theirs', async () => {
    await loadNicknames();
    expect(nicknameOf('j')).toBe('Jermaine');
    expect(withNickname({ id: 'j', name: null, email: 'j@example.com' })).toEqual({ id: 'j', name: 'Jermaine', email: 'j@example.com' });
    expect(withNickname({ id: 'x', name: 'Sam' })).toEqual({ id: 'x', name: 'Sam' });
  });

  it('renames, and goes back to their own name when cleared', async () => {
    await setNickname('me', 's', '  Shaun   J ');
    expect(upserts).toHaveLength(1);
    expect(nicknameOf('s')).toBe('Shaun J');
    await setNickname('me', 's', '');
    expect(nicknameOf('s')).toBeUndefined();
  });
});
