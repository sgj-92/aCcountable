import { assertEquals } from 'jsr:@std/assert@1';

import { checkinSummary, checklistInput, cleanCode, inviteProblem, newCode, reviewInput, shareFrom, shortDay, validEmail, viewRange, visibleRange } from '../coach/logic.ts';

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

Deno.test('coach: share-from dates are checked, and nothing before them is in view', () => {
  assertEquals(shareFrom(undefined), null);
  assertEquals(shareFrom(''), null);
  assertEquals(shareFrom('2026-12-01', '2026-12-09'), '2026-12-01');
  // A later day is kept (they see nothing until then), up to a year ahead.
  assertEquals(shareFrom('2027-01-01', '2026-12-09'), '2027-01-01');
  assertEquals(shareFrom('2029-01-01', '2026-12-09'), '2027-12-10');
  assertEquals(shareFrom('1 Dec'), undefined);
  assertEquals(shareFrom(5), undefined);
  const r = { from: '2026-11-01', to: '2026-12-13' };
  assertEquals(visibleRange(r, null), r);
  assertEquals(visibleRange(r, '2026-10-01'), r);
  assertEquals(visibleRange(r, '2026-12-01'), { from: '2026-12-01', to: '2026-12-13' });
  // After the range: an empty one (from > to), so every dated query returns nothing.
  assertEquals(visibleRange(r, '2026-12-20'), { from: '2026-12-20', to: '2026-12-13' });
});

Deno.test('reviewInput checks a day review', () => {
  assertEquals(reviewInput({ clientId: 'c', date: '2026-12-24', verdict: 'good', comment: '  Solid  ' }), { clientId: 'c', date: '2026-12-24', verdict: 'good', comment: 'Solid', met: null });
  assertEquals(reviewInput({ clientId: 'c', date: '2026-12-24', met: 'partly' })?.met, 'partly');
  assertEquals(reviewInput({ clientId: 'c', date: '2026-12-24', met: 'maybe' }), null);
  assertEquals(reviewInput({ clientId: 'c', date: '2026-12-24' }), null);
  assertEquals(reviewInput({ clientId: 'c', date: '2026-12-24', verdict: 'off', comment: '   ' })?.comment, null);
  assertEquals(reviewInput({ clientId: 'c', date: '2026-12-24', verdict: 'meh' }), null);
  assertEquals(reviewInput({ clientId: 'c', date: '24 Dec', verdict: 'good' }), null);
  assertEquals(reviewInput({ date: '2026-12-24', verdict: 'good' }), null);
  assertEquals(reviewInput({ clientId: 'c', date: '2026-12-24', verdict: 'good', comment: 'x'.repeat(1001) }), null);
  assertEquals(shortDay('2026-12-24'), 'Thu 24 Dec');
});

Deno.test('checklistInput checks expectations and items', () => {
  const ok = checklistInput({
    clientId: 'c',
    expectations: '  Log by 9pm  ',
    items: [
      { id: 'a1', title: ' 10k   steps ', cadence: 'daily' },
      { id: 'b2', title: '', cadence: 'weekly' },
      { id: 'c3', title: 'Weigh in', cadence: 'weekly' },
    ],
  });
  assertEquals(ok, {
    clientId: 'c',
    expectations: 'Log by 9pm',
    items: [
      { id: 'a1', title: '10k steps', cadence: 'daily' },
      { id: 'c3', title: 'Weigh in', cadence: 'weekly' },
    ],
  });
  assertEquals(checklistInput({ clientId: 'c', expectations: '', items: [] }), { clientId: 'c', expectations: null, items: [] });
  assertEquals(checklistInput({ clientId: 'c', items: [{ id: 'a', title: 'x', cadence: 'monthly' }] }), null);
  assertEquals(checklistInput({ clientId: 'c', items: [{ id: 'a', title: 'x', cadence: 'daily' }, { id: 'a', title: 'y', cadence: 'daily' }] }), null);
  assertEquals(checklistInput({ clientId: 'c', items: Array.from({ length: 21 }, (_, n) => ({ id: `i${n}`, title: 'x', cadence: 'daily' })) }), null);
  assertEquals(checklistInput({ clientId: 'c', items: 'nope' }), null);
  // A number of days a week.
  assertEquals(checklistInput({ clientId: 'c', items: [{ id: 'g', title: 'Gym', cadence: 'days', days: 3 }] })?.items, [{ id: 'g', title: 'Gym', cadence: 'days', days: 3 }]);
  assertEquals(checklistInput({ clientId: 'c', items: [{ id: 'g', title: 'Gym', cadence: 'days', days: 7 }] })?.items, [{ id: 'g', title: 'Gym', cadence: 'daily' }]);
  assertEquals(checklistInput({ clientId: 'c', items: [{ id: 'g', title: 'Gym', cadence: 'days', days: 1 }] })?.items, [{ id: 'g', title: 'Gym', cadence: 'weekly' }]);
  assertEquals(checklistInput({ clientId: 'c', items: [{ id: 'g', title: 'Gym', cadence: 'days', days: 9 }] }), null);
  assertEquals(checklistInput({ clientId: 'c', items: [{ id: 'g', title: 'Gym', cadence: 'days' }] }), null);
});

Deno.test('checkinSummary: a simple check-in in a line', () => {
  assertEquals(checkinSummary('on', false, 1, null), 'Eating on plan · Trained');
  assertEquals(checkinSummary('mostly', false, 2, null), 'Eating mostly on plan · Trained (2 sessions)');
  assertEquals(checkinSummary('off', true, 0, null), 'Eating off plan · Rest day');
  assertEquals(checkinSummary(null, false, 0, 'Walked the dog'), 'Trained');
  assertEquals(checkinSummary(null, false, 0, null), 'Checked in');
});

Deno.test('checklistInput takes From and To dates, or leaves them alone', () => {
  const base = { clientId: 'c', expectations: '', items: [{ id: 'a1', title: 'Steps', cadence: 'daily' }] };
  assertEquals(checklistInput(base)?.startsOn, undefined);
  assertEquals(checklistInput({ ...base, startsOn: '2027-01-04', endsOn: null }), {
    clientId: 'c',
    expectations: null,
    items: [{ id: 'a1', title: 'Steps', cadence: 'daily' }],
    startsOn: '2027-01-04',
    endsOn: null,
  });
  assertEquals(checklistInput({ ...base, startsOn: '2027-01-04', endsOn: '2027-01-03' }), null);
  assertEquals(checklistInput({ ...base, startsOn: 'soon' }), null);
});

