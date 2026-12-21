// Finding a demonstration video for an exercise, without the network: cleaning the name, reading
// video ids out of links, and ranking YouTube search results.

export interface DemoVideo {
  id: string;
  title: string;
  channel: string;
  seconds?: number | null;
}

/** The exercise name as typed, tidied: one line, single spaces, 1–80 characters (else null). */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return s ? s : null;
}

export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

const ID = /^[A-Za-z0-9_-]{11}$/;

/** A YouTube video id from a link (watch, youtu.be, shorts, embed), or null. */
export function youtubeId(url: string): string | null {
  const m =
    url.match(/(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/i) ?? null;
  return m && ID.test(m[1]) ? m[1] : null;
}

/** Every video id in a piece of text, in order, once each. */
export function idsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s)\]>"']+/g)) {
    const id = youtubeId(m[0]);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** ISO 8601 duration ("PT1M30S") in seconds, or null. */
export function isoSeconds(d: string | null | undefined): number | null {
  const m = d?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const [, days, h, min, s] = m.map((x) => Number(x ?? 0));
  return days * 86400 + h * 3600 + min * 60 + s;
}

export interface Candidate extends DemoVideo {
  views?: number | null;
}

const GOOD = /\b(how to|proper form|form|technique|tutorial|demo|demonstration|guide|tips|correctly|explained|mistakes)\b/i;
const BAD = /\b(fail|fails|reaction|prank|challenge|vs\.?|full workout|minute workout|min workout|follow along|routine|asmr|music|meme)\b/i;
const STOP = new Set(['the', 'a', 'an', 'with', 'and', 'of', 'to', 'on', 'for', 'each', 'side']);

/**
 * How well a video suits as a demonstration of the exercise: names it, is a how-to, and is short
 * enough to watch between sets. Long videos (over 20 minutes) and live streams score nothing.
 */
export function score(c: Candidate, exercise: string): number {
  if (c.seconds != null && (c.seconds === 0 || c.seconds > 20 * 60)) return -Infinity;
  const title = c.title.toLowerCase();
  const words = nameKey(exercise)
    .split(/[\s/-]+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w));
  const stem = (w: string) => w.replace(/(es|s)$/, '');
  const matched = words.filter((w) => title.includes(stem(w))).length;
  let s = words.length ? (matched / words.length) * 4 : 0;
  // A video that doesn't name the exercise at all is probably about something else.
  if (words.length && !matched) s -= 4;
  if (GOOD.test(c.title)) s += 2;
  if (BAD.test(c.title)) s -= 3;
  if (c.seconds != null) s += c.seconds >= 20 && c.seconds <= 8 * 60 ? 2 : c.seconds <= 15 * 60 ? 0.5 : -1;
  if (c.views) s += Math.min(2, Math.log10(Math.max(1, c.views)) / 3);
  return s;
}

/** The best few, best first. */
export function rank(cands: Candidate[], exercise: string, max = 5): DemoVideo[] {
  const seen = new Set<string>();
  return cands
    .filter((c) => ID.test(c.id) && !seen.has(c.id) && seen.add(c.id))
    .map((c) => ({ c, s: score(c, exercise) }))
    .filter((x) => x.s > -Infinity)
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .map(({ c }) => ({ id: c.id, title: c.title.slice(0, 200), channel: c.channel.slice(0, 100), seconds: c.seconds ?? null }));
}

/** HTML entities YouTube leaves in titles ("Squat &amp; Lunge"). */
export function unescapeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, '’')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}
