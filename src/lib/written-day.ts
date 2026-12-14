/**
 * A day written out in your own words, for a diary-only day. It's kept exactly as you typed it, as
 * the day's note; only a line that starts with a time ("13:00 chicken wrap, apple") also goes on
 * your timeline, as one entry at that time (and it leaves the note, so it isn't there twice).
 */
import { parseClock } from './fasting';

export interface WrittenLine {
  /** Minutes after midnight. */
  minutes: number;
  /** The rest of the line, as written. */
  text: string;
}

export interface WrittenDay {
  /** Everything that isn't a timed line, as written. */
  note: string;
  timed: WrittenLine[];
}

/** "08:30", "8.30", "8am", "7:15pm" at the start of a line, as minutes; and the rest of the line. */
function leadingTime(line: string): { minutes: number | null; rest: string } {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b\s*[-–·:]?\s*/i.exec(line);
  if (!m || (!m[2] && !m[3])) return { minutes: null, rest: line };
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (m[3]) {
    const pm = m[3].toLowerCase() === 'pm';
    if (h < 1 || h > 12) return { minutes: null, rest: line };
    h = (h % 12) + (pm ? 12 : 0);
  }
  const minutes = parseClock(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
  return minutes == null ? { minutes: null, rest: line } : { minutes, rest: line.slice(m[0].length).trim() };
}

export function splitWrittenDay(text: string): WrittenDay {
  const kept: string[] = [];
  const timed: WrittenLine[] = [];
  for (const raw of text.split('\n')) {
    const t = leadingTime(raw.replace(/^[\s•*\-–]+/, ''));
    if (t.minutes != null && t.rest) timed.push({ minutes: t.minutes, text: t.rest.slice(0, 200) });
    else kept.push(raw.trimEnd());
  }
  const note = kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { note, timed };
}
