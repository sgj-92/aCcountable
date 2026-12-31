// Runs the widget layouts (as the widget runtimes would) with sample data in each size, so a
// mistake that would leave the widget blank shows up here. UI components are stand-ins.
import { describe, expect, it, jest } from '@jest/globals';

const layouts: Record<string, (props: unknown, env: unknown) => unknown> = {};
const initial: Record<string, { mode?: string }> = {};
const shown: Record<string, { mode?: string }[]> = {};
jest.mock('expo-widgets', () => ({
  createWidget: (name: string, layout: (props: unknown, env: unknown) => unknown, props: { mode?: string }) => {
    layouts[name] = layout;
    initial[name] = props;
    return {
      updateTimeline(entries: { props: { mode?: string } }[]) {
        (shown[name] ??= []).push(entries[0].props);
      },
      updateSnapshot(p: { mode?: string }) {
        (shown[name] ??= []).push(p);
      },
      getTimeline: () => Promise.resolve([]),
    };
  },
}));
const stub = () => new Proxy({}, { get: () => () => null });
jest.mock('@expo/ui/swift-ui', () => stub());
jest.mock('@expo/ui/swift-ui/modifiers', () => stub());
jest.mock('@expo/ui/jetpack-compose', () => stub());
jest.mock('@expo/ui/jetpack-compose/modifiers', () => stub());

const now = new Date(2026, 11, 25, 12);
const key = '2026-12-25';
const base = { date: key, kcal: 1200, kcalTarget: 2100, protein: 90, proteinTarget: 160, fat: 40, fatTarget: 70, carbs: 120, carbsTarget: 220 };
const today = {
  ...base,
  mode: 'today' as const,
  training: 'Padel · 18:00 · done\nLower-body strength · 45′',
  waterMl: 1250,
  waterTarget: 2500,
  planName: '12 weeks',
  planStart: '2026-12-07',
  planWeeks: 12,
};

/**
 * The widget runtime gets the layout as source code (the 'widget' directive compiles it to a
 * string) and supplies the components and modifiers as globals: do the same, with stand-ins.
 */
function run(source: unknown): (props: unknown, env: unknown) => unknown {
  if (typeof source === 'function') return source as (props: unknown, env: unknown) => unknown;
  const jsx = (type: unknown, props: unknown) => ({ type, props });
  const helpers = String(source).match(/\b_[a-zA-Z]+(?=\()/g)?.filter((h) => h !== "_jsx" && h !== "_jsxs") ?? [];
  if (helpers.length) throw new Error(`The layout uses compiler helpers the widget runtime lacks: ${[...new Set(helpers)].join(", ")}`);
  const scope = new Proxy(
    {},
    {
      has: (_t, k) => typeof k === 'string' && !(k in globalThis),
      get: (_t, k) => (k === '_jsx' || k === '_jsxs' ? jsx : k === Symbol.unscopables ? undefined : () => null),
    },
  );
  return new Function('scope', `with (scope) { return (${String(source)}); }`)(scope);
}

// Collects every string in the rendered tree.
function texts(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') out.push(String(node));
  else if (Array.isArray(node)) node.forEach((n) => texts(n, out));
  else if (typeof node === 'object' && 'props' in (node as object)) texts((node as { props: { children?: unknown } }).props.children, out);
  return out;
}

const checks = {
  ...base,
  mode: 'checklist' as const,
  checklist: [
    { k: 'acc:check:jay:a:2026-12-25', t: 'Drink 2.5 L water', d: true },
    { k: 'acc:check:jay:b:2026-12-25', t: '10k steps', d: false },
    { k: 'acc:check:me:c:2026-12-25', t: 'Mobility', d: false },
    { k: 'acc:check:jay:d:2026-12-21', t: 'Weigh in', d: false },
    { k: 'acc:check:jay:e:2026-12-21', t: 'Long run', d: false },
  ],
  queued: ['acc:check:jay:a:2026-12-25|1'],
};

// Every node with a button target in the rendered tree.
function buttons(node: unknown, out: { target: string; onPress: () => unknown }[] = []) {
  if (node == null || typeof node !== 'object') return out;
  if (Array.isArray(node)) node.forEach((n) => buttons(n, out));
  else if ('props' in (node as object)) {
    const p = (node as { props: { target?: string; onPress?: () => unknown; children?: unknown } }).props;
    if (p.target && p.onPress) out.push({ target: p.target, onPress: p.onPress });
    buttons(p.children, out);
  }
  return out;
}

describe('widget layouts', () => {
  for (const platform of ['ios', 'android'] as const) {
    it(`${platform}: both views in every size`, () => {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- each platform's file, fresh
        require(platform === 'ios' ? '../macros.ios' : '../macros.android');
      });
      const layout = run(layouts.Macros);
      for (const family of ['systemSmall', 'systemMedium', 'accessoryRectangular']) {
        const env = { colorScheme: 'dark', widgetFamily: family, date: now };
        for (const props of [base, today, { ...today, date: '2026-12-24' }, { ...today, training: '', planStart: '' }, { ...today, kcal: 2500 }, checks, { ...checks, checklist: [] }, { ...checks, date: '2026-12-24' }]) {
          expect(() => layout(props, env)).not.toThrow();
        }
      }
      const shown = texts(layout(today, { colorScheme: 'light', widgetFamily: 'systemMedium', date: now })).join(' | ');
      if (platform === 'ios') {
        expect(shown).toContain('Week 3 of 12 · Day 19');
        expect(shown).toContain('900');
        expect(shown).toContain('kcal left');
        expect(shown).toContain('Padel · 18:00 · done');
        expect(shown).toContain('1.25 L / 2.5 L');
        expect(texts(layout({ ...today, kcal: 2500 }, { colorScheme: 'dark', widgetFamily: 'systemSmall', date: now })).join(' ')).toContain('kcal over');
        expect(texts(layout({ ...today, date: '2026-12-24' }, { colorScheme: 'dark', widgetFamily: 'systemSmall', date: now })).join(' ')).toContain('Open aCcountable to update');
      }
    });
  }
});

describe('checklist widget', () => {
  it('ios: ticks an item on the widget and queues it for the app', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the iOS file, fresh
      require('../macros.ios');
    });
    const layout = run(layouts.Macros);
    const tree = layout(checks, { colorScheme: 'light', widgetFamily: 'systemSmall', date: now });
    const shown = texts(tree).join(' | ');
    expect(shown).toContain('1 of 5');
    expect(shown).toContain('10k steps');
    expect(shown).toContain('+1 more in the app');
    const b = buttons(tree);
    expect(b.map((x) => x.target)).toHaveLength(4);
    const next = b[1].onPress() as { checklist: { d: boolean }[]; queued: string[] };
    expect(next.checklist.map((i) => i.d)).toEqual([true, true, false, false, false]);
    expect(next.queued).toEqual(['acc:check:jay:a:2026-12-25|1', 'acc:check:jay:b:2026-12-25|1']);
    expect(texts(layout({ ...checks, date: '2026-12-24' }, { colorScheme: 'dark', widgetFamily: 'systemSmall', date: now })).join(' ')).toContain('Open aCcountable');
  });

  it('android: shows the items and what is done', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the Android file, fresh
      require('../macros.android');
    });
    const layout = run(layouts.Macros);
    const d = new Date();
    const pad = (n: number) => (n < 10 ? '0' : '') + n;
    const shown = texts(layout({ ...checks, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }, { colorScheme: 'light' })).join(' | ');
    expect(shown).toContain('1 of 5');
    expect(shown).toContain('Drink 2.5 L water');
  });
});

describe('three widgets', () => {
  for (const platform of ['ios', 'android'] as const) {
    it(`${platform}: Macros, Today and Checklist, each with its own view`, async () => {
      let handle: { show: (p: unknown) => void } | undefined;
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- each platform's file, fresh
        handle = require(platform === 'ios' ? '../macros.ios' : '../macros.android').default;
      });
      expect(Object.fromEntries(['Macros', 'Today', 'Checklist'].map((n) => [n, initial[n]?.mode]))).toEqual({
        Macros: 'macros',
        Today: 'today',
        Checklist: 'checklist',
      });
      for (const k of Object.keys(shown)) delete shown[k];
      handle!.show(base);
      await new Promise((r) => setTimeout(r, 0));
      expect(Object.fromEntries(Object.entries(shown).map(([n, p]) => [n, p[0].mode]))).toEqual({ Macros: 'macros', Today: 'today', Checklist: 'checklist' });
    });
  }
});

