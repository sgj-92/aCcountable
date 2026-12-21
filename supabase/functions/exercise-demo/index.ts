// Supabase Edge Function: finds a demonstration video on YouTube for an exercise.
//
// Signed in (Authorization: Bearer <user JWT>):
//   { name, refresh? } → { videos: [{ id, title, channel, seconds }] }, best first
//
// Found videos are remembered per exercise (exercise_demos) for everyone, so each exercise is
// looked up once. With a YOUTUBE_API_KEY secret it uses the YouTube Data API (quick, ranked by
// how well each video suits). Without one, Claude searches YouTube and picks, and every pick is
// checked to exist with YouTube's oEmbed. Secrets: ANTHROPIC_API_KEY (for the Claude search),
// YOUTUBE_API_KEY (optional), DAILY_DEMO_LIMIT (optional, per person, default 25).

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { cleanName, idsIn, isoSeconds, nameKey, rank, unescapeHtml, youtubeId, type Candidate, type DemoVideo } from './logic.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const URL_ = Deno.env.get('SUPABASE_URL')!;
const admin = () => createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const anon = () => createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });

const MODEL = 'claude-opus-5-5';
const FRESH_DAYS = 90;

async function signedInUser(req: Request): Promise<string | null> {
  const header = req.headers.get('Authorization');
  if (!header) return null;
  const { data, error } = await anon().auth.getUser(header.replace(/^Bearer\s+/i, ''));
  return error || !data.user ? null : data.user.id;
}

// ───────────── YouTube Data API ─────────────

async function fromYouTubeApi(key: string, exercise: string): Promise<DemoVideo[]> {
  const q = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    maxResults: '12',
    q: `${exercise} exercise how to proper form`,
    videoEmbeddable: 'true',
    safeSearch: 'strict',
    relevanceLanguage: 'en',
    key,
  });
  const search = await fetch(`https://www.googleapis.com/youtube/v3/search?${q}`);
  if (!search.ok) throw new Error(`YouTube search failed (${search.status})`);
  const items = ((await search.json()) as { items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }[] }).items ?? [];
  const ids = items.map((i) => i.id?.videoId).filter((id): id is string => !!id);
  if (!ids.length) return [];

  const details = await fetch(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: 'contentDetails,statistics', id: ids.join(','), key })}`);
  const info = new Map<string, { seconds: number | null; views: number | null }>();
  if (details.ok) {
    const rows = ((await details.json()) as { items?: { id: string; contentDetails?: { duration?: string }; statistics?: { viewCount?: string } }[] }).items ?? [];
    for (const r of rows) info.set(r.id, { seconds: isoSeconds(r.contentDetails?.duration), views: r.statistics?.viewCount ? Number(r.statistics.viewCount) : null });
  }
  const cands: Candidate[] = items
    .filter((i) => i.id?.videoId)
    .map((i) => ({
      id: i.id!.videoId!,
      title: unescapeHtml(i.snippet?.title ?? ''),
      channel: unescapeHtml(i.snippet?.channelTitle ?? ''),
      ...(info.get(i.id!.videoId!) ?? {}),
    }));
  return rank(cands, exercise);
}

// ───────────── Claude with web search ─────────────

const SYSTEM = `You find exercise demonstration videos on YouTube for someone training on their own, who wants to check how a move is done before doing it.

Search YouTube for the exercise you're given and pick up to 5 videos, best first. A good pick: shows the exercise itself with clear form cues (a how-to or technique video), is from a qualified coach, physio or reputable fitness channel, and is short (ideally under 5 minutes). Avoid full workouts, compilations, challenges, reactions, and videos mainly about something else. If the name is ambiguous or unusual, pick what a coach would most likely mean by it.

Reply with only the video links, one per line, as https://www.youtube.com/watch?v=<id>. No other text.`;

/** Whether YouTube knows the video (and it can be shown elsewhere): its title and channel if so. */
async function oembed(id: string): Promise<{ title: string; channel: string } | null> {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
    if (!r.ok) return null;
    const b = (await r.json()) as { title?: string; author_name?: string };
    return b.title ? { title: b.title, channel: b.author_name ?? '' } : null;
  } catch {
    return null;
  }
}

async function fromClaude(db: SupabaseClient, userId: string, apiKey: string, exercise: string): Promise<DemoVideo[]> {
  const client = new Anthropic({ apiKey });
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: `Exercise: ${exercise}` }];
  const found: string[] = [];
  let picks: string[] = [];
  // A long search can pause the turn; carry on a couple of times.
  for (let round = 0; round < 3; round++) {
    const response = await client.beta.messages.create(
      {
        model: MODEL,
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: SYSTEM,
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3, allowed_domains: ['youtube.com'] }],
        messages,
      },
      { timeout: 90_000 },
    );
    await db.from('ai_scans').insert({
      user_id: userId,
      model: response.model,
      kind: 'demo',
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
    });
    for (const b of response.content) {
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
        for (const r of b.content) {
          const id = youtubeId(r.url);
          if (id && !found.includes(id)) found.push(id);
        }
      } else if (b.type === 'text') {
        picks = [...picks, ...idsIn(b.text).filter((id) => !picks.includes(id))];
      }
    }
    if (response.stop_reason === 'refusal') break;
    if (response.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
  }

  // Claude's picks first, then anything else the searches turned up; only videos that exist.
  const order = [...picks, ...found.filter((id) => !picks.includes(id))].slice(0, 8);
  const checked = await Promise.all(order.map(async (id) => ({ id, meta: await oembed(id) })));
  const videos = checked.filter((c) => c.meta).map((c) => ({ id: c.id, title: c.meta!.title, channel: c.meta!.channel, seconds: null }));
  // Claude chose these; the ranking only drops long workouts and the like from the extras.
  const mine = videos.filter((v) => picks.includes(v.id));
  const extra = rank(
    videos.filter((v) => !picks.includes(v.id)),
    exercise,
  );
  return [...mine, ...extra].slice(0, 5);
}

// ───────────── handler ─────────────

async function overLimit(db: SupabaseClient, userId: string): Promise<boolean> {
  const limit = Number(Deno.env.get('DAILY_DEMO_LIMIT') ?? '25');
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from('ai_scans').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('kind', 'demo').gte('created_at', since);
  return (count ?? 0) >= limit;
}

async function handle(userId: string, body: Record<string, unknown>) {
  const name = cleanName(body.name);
  if (!name) return json({ error: 'Which exercise?' }, 400);
  const key = nameKey(name);
  const db = admin();

  if (body.refresh !== true) {
    const cached = await db.from('exercise_demos').select('videos,created_at').eq('name_key', key).maybeSingle();
    const row = cached.data as { videos: DemoVideo[]; created_at: string } | null;
    if (row?.videos?.length && Date.now() - Date.parse(row.created_at) < FRESH_DAYS * 86_400_000) return json({ videos: row.videos });
  }

  const ytKey = Deno.env.get('YOUTUBE_API_KEY');
  let videos: DemoVideo[] = [];
  let source: 'youtube' | 'search' = 'youtube';
  if (ytKey) {
    try {
      videos = await fromYouTubeApi(ytKey, name);
    } catch (e) {
      console.warn('exercise-demo youtube', e instanceof Error ? e.message : e);
    }
  }
  if (!videos.length) {
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) return json({ error: 'Finding videos isn’t set up yet.' }, 503);
    if (await overLimit(db, userId)) return json({ error: 'That’s a lot of lookups today. Try searching YouTube instead.' }, 429);
    source = 'search';
    videos = await fromClaude(db, userId, apiKey, name);
  }

  if (videos.length) {
    await db.from('exercise_demos').upsert({ name_key: key, videos, source, created_at: new Date().toISOString() });
  }
  return json({ videos });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  const me = await signedInUser(req);
  if (!me) return json({ error: 'Not signed in' }, 401);
  try {
    return await handle(me, body);
  } catch (e) {
    console.error('exercise-demo', e instanceof Error ? e.message : e);
    return json({ error: 'Couldn’t look for a video just now. Try again, or search YouTube.' }, 500);
  }
});
