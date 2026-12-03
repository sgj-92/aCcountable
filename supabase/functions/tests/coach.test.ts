import { assertEquals } from 'jsr:@std/assert@1';

import { cleanCode, inviteProblem, newCode, validEmail, viewRange } from '../coach/logic.ts';

Deno.test('coach: invite codes are 10 unambiguous characters, and typed codes are cleaned', () => {
  const c = newCode();
  assertEquals(c.length, 10);
  assertEquals(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/.test(c), true);
  assertEquals(newCode((n) => new Uint8Array(n)), 'AAAAAAAAAA');
  assertEquals(cleanCode(' k7qm-3xpa-wn '), 'K7QM3XPAWN');
  assertEquals(cleanCode('abc'), null);
  assertEquals(cleanCode(42), null);
});

Deno.test('coach: an invite works once, before it expires', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const base = { code: 'K7QM3XPAWN', owner_id: 'o', expires_at: '2026-12-10T12:00:00Z', used_by: null };
  assertEquals(inviteProblem(base, now), null);
  assertEquals(inviteProblem(null, now)?.includes('isn’t valid'), true);
  assertEquals(inviteProblem({ ...base, used_by: 'c' }, now)?.includes('already been used'), true);
  assertEquals(inviteProblem({ ...base, expires_at: '2026-12-01T00:00:00Z' }, now)?.includes('expired'), true);
});

Deno.test('coach: emails and view ranges are checked', () => {
  assertEquals(validEmail(' Coach@Example.com '), 'coach@example.com');
  assertEquals(validEmail('nope'), null);
  assertEquals(viewRange('2026-10-01', '2026-12-06'), { from: '2026-10-01', to: '2026-12-06' });
  assertEquals(viewRange('2026-01-01', '2026-12-06'), null);
  assertEquals(viewRange('2026-12-06', '2026-12-01'), null);
  assertEquals(viewRange('x', '2026-12-01'), null);
});
