// Runs the widget layouts (as the widget runtimes would) with sample data in each size, so a
// mistake that would leave the widget blank shows up here. UI components are stand-ins.
import { describe, expect, it, jest } from '@jest/globals';

const layouts: Record<string, (props: unknown, env: unknown) => unknown> = {};
jest.mock('expo-widgets', () => ({
  createWidget: (name: string, layout: (props: unknown, env: unknown) => unknown) => {
    layouts[name] = layout;
    return { updateTimeline() {}, updateSnapshot() {} };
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
        for (const props of [base, today, { ...today, date: '2026-12-24' }, { ...today, training: '', planStart: '' }, { ...today, kcal: 2500 }]) {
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
