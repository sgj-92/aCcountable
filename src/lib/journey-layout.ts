/**
 * Where the Journey road goes. Instead of one repeating wave, the road is built from sections:
 * straights, long sweeps across the screen, gentle meanders, tight zig-zags and hairpins. Each
 * stop sits somewhere across the width (not only hard left or right), rows are as tall as their
 * card needs (straights a little longer), and the road between stops is a smooth spline. Each
 * card goes on whichever side of the road has room.
 *
 * The shape comes from a seeded random sequence, so the same journey always draws the same road.
 */
import type { JourneyItem } from './journey-logic';

export const ROAD_WIDTH = 28;
/** Half the road with its grass verge: what a card must keep clear of. */
const CLEAR = ROAD_WIDTH / 2 + 14 + 8;
const MARGIN = 14;
/** Room above and below the card in its row, where the road bends between stops. */
const INSET = 34;
const MIN_CARD = 196;
const MAX_CARD = 340;

type Pt = { x: number; y: number };

export interface StopLayout {
  /** Top of the row in the list, and its height. */
  offset: number;
  height: number;
  /** The stop's marker, in the row's own coordinates. */
  x: number;
  y: number;
  /** The road through this row: from the stop before, through this one, to the stop after (row coordinates). */
  path: string;
  /** The same road split at this stop (for today: travelled before, still to come after). */
  before: string;
  after: string;
  /** How far along the whole road the path starts, so dashes line up between rows. */
  dashOffset: number;
  dashOffsetAfter: number;
  card: { left: number; width: number; top: number; height: number };
}

/** A small seeded random generator (mulberry32). */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 2166136261);

export type Section = 'straight' | 'sweep' | 'meander' | 'zigzag' | 'hairpin';

/**
 * Positions across the road for n stops, from -1 (far left) to 1 (far right), section by section.
 * Stops keep off the exact centre line (|p| ≥ 0.12) so their card has room beside them; the
 * road itself crosses the middle freely between stops.
 */
export function roadPositions(n: number, seed: number): { p: number; section: Section }[] {
  const rnd = seeded(seed);
  const out: { p: number; section: Section }[] = [];
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const away = (p: number) => (Math.abs(p) < 0.12 ? (p < 0 ? -0.12 : 0.12) : Math.max(-1, Math.min(1, p)));
  let p = 0.45;
  let last: Section | null = null;
  while (out.length < n) {
    const section = pick((['straight', 'sweep', 'meander', 'zigzag', 'hairpin'] as Section[]).filter((s) => s !== last));
    last = section;
    const push = (v: number) => out.length < n && out.push({ p: away(v), section });
    if (section === 'straight') {
      // A run down one lane, drifting a touch.
      const lane = (rnd() < 0.5 ? -1 : 1) * (0.2 + rnd() * 0.55);
      const len = 2 + Math.floor(rnd() * 3);
      for (let i = 0; i < len; i++) push(lane + (rnd() - 0.5) * 0.08);
      p = lane;
    } else if (section === 'sweep') {
      // A long, even curve across the screen.
      const to = (p > 0 ? -1 : 1) * (0.45 + rnd() * 0.5);
      const len = 3 + Math.floor(rnd() * 3);
      for (let i = 1; i <= len; i++) push(p + ((to - p) * i) / len);
      p = to;
    } else if (section === 'meander') {
      // Gentle S-bends either side of a lane.
      const base = (rnd() - 0.5) * 0.6;
      const amp = 0.25 + rnd() * 0.3;
      const len = 3 + Math.floor(rnd() * 3);
      const phase = rnd() * Math.PI;
      for (let i = 0; i < len; i++) push(base + amp * Math.sin(phase + i * 1.3));
      p = out[out.length - 1]?.p ?? p;
    } else if (section === 'zigzag') {
      // Side to side, each swing a different size.
      const len = 3 + Math.floor(rnd() * 3);
      let s = p > 0 ? -1 : 1;
      for (let i = 0; i < len; i++, s = -s) push(s * (0.35 + rnd() * 0.6));
      p = out[out.length - 1]?.p ?? p;
    } else {
      // A hairpin: right out to one edge and back across to the other.
      const s = p > 0 ? 1 : -1;
      push(s * 0.95);
      push(-s * 0.9);
      p = -s * 0.9;
    }
  }
  return out;
}

/** Roughly how tall a stop's card is, from the lines it shows. */
export function cardHeight(item: JourneyItem): number {
  const LINE = 21;
  const PAD = 24;
  if (item.kind === 'month') return 34;
  if (item.kind !== 'day') return PAD + 16 + 27 + (item.kind === 'phase' ? (item.focus ? 2 : 1) * 18 : 18);
  const d = item.day;
  const future = d.when === 'future';
  const training = future ? d.planned : d.training;
  let lines = 1;
  if (d.weight != null) lines++;
  if (training.length) lines++;
  if (d.when === 'today' && d.planned.some((p) => p.status === 'planned')) lines++;
  if (!future && d.planned.some((p) => p.status === 'skipped' || (p.status === 'planned' && d.when === 'past'))) lines++;
  if (d.dayTypes.length && (future || !training.length)) lines++;
  if (!future && (d.eaten ?? 0) > 0) lines++;
  if (d.reviews.length) lines++;
  let h = PAD + lines * LINE;
  if (d.food || d.effort) h += 26;
  else if (!future) h += 20;
  else if (!training.length && !d.dayTypes.length) h += 18;
  return h;
}

/** A Catmull-Rom spline through the stops, as cubic Bézier pieces. */
function bezier(a: Pt, b: Pt, before: Pt, after: Pt) {
  return {
    c1: { x: a.x + (b.x - before.x) / 6, y: a.y + (b.y - before.y) / 6 },
    c2: { x: b.x - (after.x - a.x) / 6, y: b.y - (after.y - a.y) / 6 },
  };
}

const at = (a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
    y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
  };
};

const f = (n: number) => Math.round(n * 10) / 10;

export function layoutJourney(items: JourneyItem[], width: number): StopLayout[] {
  const n = items.length;
  if (!n || width <= 0) return [];
  const positions = roadPositions(n, hash(items[0].key));
  const cx = width / 2;
  const reach = Math.max(40, Math.min(width / 2 - 40, 230));

  // Rows: as tall as the card needs, straights a little longer, zig-zags tighter.
  const heights = items.map((item, i) => {
    const extra = { straight: 40, sweep: 24, meander: 16, zigzag: 0, hairpin: 8 }[positions[i].section];
    return Math.round(Math.max(150, cardHeight(item) + 2 * INSET + extra));
  });
  const offsets: number[] = [];
  heights.reduce((sum, h, i) => ((offsets[i] = sum), sum + h), 0);
  // On a narrow phone a stop near the middle leaves no room for its card: keep stops far enough
  // out for one, spreading the rest of the range evenly (so the road still varies).
  const pMin = Math.min(0.6, Math.max(0.12, (MIN_CARD + CLEAR + MARGIN - cx) / reach + 0.06));
  const spread = (p: number) => Math.sign(p) * (pMin + ((Math.abs(p) - 0.12) / 0.88) * (1 - pMin));
  const pts: Pt[] = items.map((_, i) => ({ x: cx + spread(positions[i].p) * reach, y: offsets[i] + heights[i] / 2 }));
  const P = (i: number): Pt =>
    i < 0 ? { x: pts[0].x, y: pts[0].y + (i * heights[0]) } : i >= n ? { x: pts[n - 1].x, y: pts[n - 1].y + (i - n + 1) * heights[n - 1] } : pts[i];

  // Each piece of road between stop i and i + 1, and its length (for the dashes).
  const pieces = Array.from({ length: n + 1 }, (_, k) => {
    const i = k - 1;
    const a = P(i);
    const b = P(i + 1);
    const { c1, c2 } = bezier(a, b, P(i - 1), P(i + 2));
    let len = 0;
    let prev = a;
    for (let s = 1; s <= 12; s++) {
      const q = at(a, c1, c2, b, s / 12);
      len += Math.hypot(q.x - prev.x, q.y - prev.y);
      prev = q;
    }
    return { a, b, c1, c2, len };
  });
  // Distance along the road to the start of each piece.
  const along: number[] = [];
  pieces.reduce((sum, p, k) => ((along[k] = sum), sum + p.len), 0);

  return items.map((item, i) => {
    const top = offsets[i];
    const h = heights[i];
    const into = pieces[i]; // stop i-1 → i
    const out = pieces[i + 1]; // stop i → i+1
    const local = (q: Pt) => `${f(q.x)} ${f(q.y - top)}`;
    const seg = (s: typeof into) => `C${local(s.c1)} ${local(s.c2)} ${local(s.b)}`;
    const before = `M${local(into.a)} ${seg(into)}`;
    const after = `M${local(out.a)} ${seg(out)}`;

    // The card: centred in the row, beside the road wherever the road leaves most room.
    const ch = Math.min(cardHeight(item), h - 2 * INSET + 10);
    const cardTop = (h - ch) / 2;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const s of [into, out]) {
      for (let t = 0; t <= 1.0001; t += 1 / 24) {
        const q = at(s.a, s.c1, s.c2, s.b, t);
        const y = q.y - top;
        if (y >= cardTop - 6 && y <= cardTop + ch + 6) {
          minX = Math.min(minX, q.x);
          maxX = Math.max(maxX, q.x);
        }
      }
    }
    if (!Number.isFinite(minX)) minX = maxX = pts[i].x;
    const leftRoom = minX - CLEAR - MARGIN;
    const rightRoom = width - MARGIN - (maxX + CLEAR);
    const onLeft = leftRoom >= rightRoom;
    const room = Math.max(leftRoom, rightRoom);
    const cardW = Math.max(MIN_CARD, Math.min(MAX_CARD, room));
    // Sit the card close to the road on wide screens rather than out at the edge.
    const left = onLeft ? Math.max(MARGIN, minX - CLEAR - cardW) : Math.min(width - MARGIN - cardW, maxX + CLEAR);

    return {
      offset: top,
      height: h,
      x: pts[i].x,
      y: h / 2,
      path: `${before} ${seg(out)}`,
      before,
      after,
      dashOffset: along[i],
      dashOffsetAfter: along[i + 1],
      card: { left: Math.round(left), width: Math.round(cardW), top: Math.round(cardTop), height: Math.round(ch) },
    };
  });
}
