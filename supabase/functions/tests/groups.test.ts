import { assertEquals } from 'jsr:@std/assert@1';

import { buildBoard, cleanGroupCode, groupName, newGroupCode, type BoardRows } from '../groups/logic.ts';

Deno.test('group codes: 8 readable characters, typed any way', () => {
  const code = newGroupCode();
  assertEquals(code.length, 8);
  assertEquals(/[01OIL]/.test(code), false);
  assertEquals(cleanGroupCode('k7qm-3xpa'), 'K7QM3XPA');
  assertEquals(cleanGroupCode(' K7QM 3XPA '), 'K7QM3XPA');
  assertEquals(cleanGroupCode('K7QM3XP'), null);
  assertEquals(groupName('  Padel   crew '), 'Padel crew');
  assertEquals(groupName('   '), null);
});

const base: BoardRows = {
  date: '2026-12-15',
  me: 'b',
  members: [
    { user_id: 'a', role: 'owner', visible_from: '2026-12-14', joined_at: '2026-12-14T08:00:00Z' },
    { user_id: 'b', role: 'member', visible_from: null, joined_at: '2026-12-14T09:00:00Z' },
  ],
  profiles: [
    { id: 'a', display_name: 'Sam', meal_slots: null },
    { id: 'b', display_name: 'Jo', meal_slots: null },
  ],
  targets: [{ user_id: 'a', date: '2026-12-15', kcal: 2100, protein_g: 160 }],
  food: [
    { user_id: 'a', date: '2026-12-13', name: 'Before joining', meal: 'lunch', kcal: 500, protein_g: 1, carbs_g: 1, fat_g: 1, serving: null, grams: null, eaten_at: null, group_id: null, group_name: null, position: null, created_at: 'x' },
    { user_id: 'a', date: '2026-12-15', name: 'Porridge', meal: 'breakfast', kcal: 350, protein_g: 12, carbs_g: 50, fat_g: 8, serving: null, grams: 250, eaten_at: 480, group_id: null, group_name: null, position: null, created_at: 'x' },
    { user_id: 'b', date: '2026-12-08', name: 'Toast', meal: 'breakfast', kcal: 200, protein_g: 6, carbs_g: 30, fat_g: 4, serving: null, grams: null, eaten_at: null, group_id: null, group_name: null, position: null, created_at: 'x' },
  ],
  sessions: [{ user_id: 'a', date: '2026-12-15', activity: 'padel', whoop_activity: null, duration_min: 90, actual_duration_min: null, actual_kcal: null, start_time: '18:00' }],
  planned: [],
  steps: [
    { user_id: 'a', date: '2026-12-13', steps: 9000 },
    { user_id: 'a', date: '2026-12-15', steps: 4000 },
    { user_id: 'a', date: '2026-12-14', steps: 11000 },
  ],
  weighIns: [
    { user_id: 'a', date: '2026-12-01', weight_kg: 90 },
    { user_id: 'a', date: '2026-12-15', weight_kg: 88.4 },
  ],
  closed: [],
  diary: [],
  notes: [],
  cheers: [{ from_id: 'b', to_id: 'a' }],
};

Deno.test('board: you first, only what each member shares', () => {
  const [me, sam] = buildBoard(base);
  assertEquals(me.id, 'b');
  assertEquals(me.you, true);
  assertEquals(me.loggedDays, []); // the 8th is outside the week
  assertEquals(sam.name, 'Sam');
  assertEquals(sam.target, { kcal: 2100, protein_g: 160 });
  assertEquals(sam.food.map((f) => f.name), ['Porridge']);
  assertEquals(sam.loggedDays, ['2026-12-15']);
  // Shares from the 14th: nothing earlier.
  assertEquals(sam.steps, [
    { date: '2026-12-14', steps: 11000 },
    { date: '2026-12-15', steps: 4000 },
  ]);
  assertEquals(sam.weighIns, [{ date: '2026-12-15', weight_kg: 88.4 }]);
  assertEquals(sam.sessions.length, 1);
  assertEquals(sam.cheers, { count: 1, mine: true });
  assertEquals(sam.hidden, false);
});

Deno.test('board: a date before someone shares from is hidden', () => {
  const [, sam] = buildBoard({ ...base, date: '2026-12-13' });
  assertEquals(sam.hidden, true);
  assertEquals(sam.food, []);
});
