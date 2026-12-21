import { describe, expect, it } from '@jest/globals';

import { cleanName, idsIn, isoSeconds, rank, unescapeHtml, youtubeId } from '../../../supabase/functions/exercise-demo/logic';

describe('exercise demo links', () => {
  it('reads ids from every kind of YouTube link', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ&t=10')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://m.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://www.youtube.com/@channel')).toBeNull();
    expect(youtubeId('https://www.youtube.com/watch?v=short')).toBeNull();
  });
  it('finds links in a reply, once each, in order', () => {
    const text = 'https://www.youtube.com/watch?v=aaaaaaaaaaa\nhttps://youtu.be/bbbbbbbbbbb\nhttps://www.youtube.com/watch?v=aaaaaaaaaaa';
    expect(idsIn(text)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  });
  it('durations', () => {
    expect(isoSeconds('PT1M30S')).toBe(90);
    expect(isoSeconds('PT1H2M')).toBe(3720);
    expect(isoSeconds('P0D')).toBe(0);
    expect(isoSeconds('nonsense')).toBeNull();
  });
  it('names and titles', () => {
    expect(cleanName('  Goblet\n squat ')).toBe('Goblet squat');
    expect(cleanName('')).toBeNull();
    expect(cleanName(4)).toBeNull();
    expect(unescapeHtml('Squat &amp; Lunge: &quot;form&quot;')).toBe('Squat & Lunge: "form"');
  });
});

describe('ranking demos', () => {
  const v = (id: string, title: string, seconds: number | null, views = 10_000) => ({ id: id.padEnd(11, 'x'), title, channel: 'C', seconds, views });
  it('prefers a short how-to that names the exercise', () => {
    const out = rank(
      [
        v('full', '30 minute full workout with goblet squats', 1800),
        v('fail', 'Goblet squat fails compilation', 200),
        v('good', 'How to do a Goblet Squat (proper form)', 75),
        v('ok', 'Goblet squat', 120),
        v('other', 'Bench press technique', 90),
      ],
      'Goblet squat',
    );
    expect(out.map((x) => x.id.replace(/x+$/, ''))).toEqual(['good', 'ok', 'fail', 'other']);
  });
  it('drops live streams and duplicates, and caps the list', () => {
    const many = Array.from({ length: 8 }, (_, i) => v(`v${i}`, 'Plank how to', 60));
    expect(rank([v('live', 'Plank how to', 0), ...many, many[0]], 'Plank')).toHaveLength(5);
  });
});
