// Supabase Edge Function: analyse a meal photo with Claude and return
// per-item calorie + macro estimates as validated JSON.
//
// Secrets (set with `supabase secrets set ...`):
//   ANTHROPIC_API_KEY   required
//   DAILY_SCAN_LIMIT    optional, default 60 scans per user per day
// SUPABASE_URL / SUPABASE_ANON_KEY are injected by the platform.

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

const MODEL = 'claude-opus-5-5';
const MAX_IMAGE_BASE64_CHARS = 7_000_000; // ~5 MB decoded
const MAX_PHOTOS = 6;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MediaType = z.enum(['image/jpeg', 'image/png', 'image/webp']);
const RequestSchema = z.object({
  // One photo (older app versions send just this)…
  imageBase64: z.string().min(100).max(MAX_IMAGE_BASE64_CHARS).optional(),
  mediaType: MediaType.default('image/jpeg'),
  // …or several of the same meal (angles, parts of it, a label).
  images: z
    .array(z.object({ data: z.string().min(100).max(MAX_IMAGE_BASE64_CHARS), mediaType: MediaType.default('image/jpeg') }))
    .min(1)
    .max(MAX_PHOTOS)
    .optional(),
  note: z.string().max(500).optional(),
  // "label": read a nutrition label exactly (per 100 g and per serving) instead of estimating a meal.
  mode: z.enum(['meal', 'label']).default('meal'),
  // Follow-ups: each earlier estimate and the person's reply to it, oldest first.
  turns: z
    .array(z.object({ previous: z.unknown(), reply: z.string().trim().min(1).max(1000) }))
    .max(6)
    .optional(),
});

// JSON Schema handed to Claude's structured outputs, so the reply is always parseable.
const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_food', 'meal_name', 'items', 'notes'],
  properties: {
    is_food: {
      type: 'boolean',
      description: 'False if the photo does not show food or drink.',
    },
    meal_name: { type: 'string', description: 'Short name for the whole meal, e.g. "Chicken burrito bowl".' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'portion', 'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'confidence'],
        properties: {
          name: { type: 'string' },
          portion: { type: 'string', description: 'Human-readable portion, e.g. "1 cup", "2 slices".' },
          grams: { type: 'number', description: 'Estimated edible weight in grams.' },
          kcal: { type: 'number' },
          protein_g: { type: 'number' },
          carbs_g: { type: 'number' },
          fat_g: { type: 'number' },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
        },
      },
    },
    notes: {
      type: 'string',
      description: 'One or two sentences on key assumptions (hidden oils, sauces, portion cues). Empty if none.',
    },
  },
} as const;

// Validate the model output too: belt and braces before it reaches the app.
const ResultSchema = z.object({
  is_food: z.boolean(),
  meal_name: z.string(),
  items: z.array(
    z.object({
      name: z.string(),
      portion: z.string(),
      grams: z.number().nonnegative(),
      kcal: z.number().nonnegative(),
      protein_g: z.number().nonnegative(),
      carbs_g: z.number().nonnegative(),
      fat_g: z.number().nonnegative(),
      confidence: z.enum(['low', 'medium', 'high']),
    }),
  ),
  notes: z.string(),
});

const SYSTEM_PROMPT = `You are a sports nutritionist estimating the nutrition of a meal from a photo for a calorie-tracking app used by an athlete. The user will review and edit your numbers, so give your single best estimate rather than ranges.

How to estimate:
- Identify each distinct food or drink separately (e.g. rice, chicken, sauce, side salad) so the user can adjust items individually.
- Judge portion size from visual cues: plate or bowl diameter (a dinner plate is typically 26-28 cm), cutlery, hands, packaging and food thickness. State the portion in everyday units and give an estimated edible weight in grams.
- Account for what is easy to miss: cooking oil and butter, dressings, sauces, cheese, sugary drinks. If something is likely but not visible (e.g. oil in a stir-fry), include it as its own item and say so in notes.
- Base calories and macros on standard nutrition references for the food as prepared. Keep each item's kcal consistent with its macros (protein 4, carbs 4, fat 9 kcal per gram, allowing for fibre and alcohol).
- If packaging with a nutrition label is visible, use the label values.
- There may be several photos of one meal: different angles, separate parts (a main, a side, a drink, a dessert) or a label for something in another photo. Combine them into one list, and count a food that appears in more than one photo only once.
- Confidence: "high" when the food and portion are clear, "medium" for typical uncertainty, "low" when the item or amount is largely guessed.
- If the user adds a note (e.g. weights, ingredients, "I ate half"), treat it as more reliable than the photo.
- If the image does not contain food or drink, set is_food to false and return an empty items list.
- The person may reply to correct an estimate ("the 288 g was raw weight", "no butter", "that's cheese, not egg"). Their reply is more reliable than the photo or your earlier assumptions: apply it, keep everything they didn't dispute, and return the complete updated list (not just the changes). Use notes to say briefly what you changed.`;

// ── Label mode: read the panel, don't estimate ──
const LABEL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_label', 'name', 'brand', 'per', 'kcal_100', 'protein_100', 'carbs_100', 'fat_100', 'serving_label', 'serving_size', 'pack_size', 'derived', 'notes'],
  properties: {
    is_label: { type: 'boolean', description: 'False if no nutrition information panel can be read.' },
    name: { type: 'string', description: 'Product name as printed on the pack (without the brand), or a short plain description if not visible.' },
    brand: { type: 'string', description: 'Brand, or empty if not visible.' },
    per: { type: 'string', enum: ['g', 'ml'], description: 'Whether the reference column is per 100 g or per 100 ml.' },
    kcal_100: { type: 'number', description: 'Energy in kcal per 100 g/ml.' },
    protein_100: { type: 'number' },
    carbs_100: { type: 'number', description: 'Total carbohydrate per 100 g/ml (EU/UK labels: the "Carbohydrate" line, not "of which sugars").' },
    fat_100: { type: 'number' },
    serving_label: { type: 'string', description: 'The serving as printed, e.g. "1 bar", "30 g", "half a pack". Empty if none.' },
    serving_size: { type: 'number', description: 'Grams (or ml) in one serving, 0 if not stated.' },
    pack_size: { type: 'number', description: 'Grams (or ml) in the whole pack if printed, else 0.' },
    derived: { type: 'boolean', description: 'True if any per-100 value had to be worked out (from per-serving values or kJ) rather than read.' },
    notes: { type: 'string', description: 'Anything the person should check (blurry digits, as-sold vs prepared). Empty if none.' },
  },
} as const;

const LabelSchema = z.object({
  is_label: z.boolean(),
  name: z.string(),
  brand: z.string(),
  per: z.enum(['g', 'ml']),
  kcal_100: z.number().nonnegative().max(1000),
  protein_100: z.number().nonnegative().max(100),
  carbs_100: z.number().nonnegative().max(100),
  fat_100: z.number().nonnegative().max(100),
  serving_label: z.string(),
  serving_size: z.number().nonnegative().max(5000),
  pack_size: z.number().nonnegative().max(20000),
  derived: z.boolean(),
  notes: z.string(),
});

const LABEL_PROMPT = `You read nutrition labels from photos for a calorie-tracking app. Transcribe what is printed: do not estimate or use typical values for the food.

- Use the per 100 g (or per 100 ml) column. If the label only gives values per serving, work out per 100 from the serving size and set derived to true.
- Energy: use the kcal figure. If only kJ is printed, divide by 4.184 and set derived to true.
- Carbohydrate is total carbohydrate. On EU/UK labels that is the "Carbohydrate" line (sugars are part of it; fibre is listed separately). On US labels use "Total Carbohydrate".
- If there are columns for the product as sold and as prepared (e.g. cereal with milk), use as sold and say so in notes.
- serving_label and serving_size come from the label ("per bar (40 g)", "30 g serving", "Serving size 2 biscuits (25 g)"). pack_size is the pack's net weight if visible (e.g. "500 g" on the front).
- The name and brand come from the packaging if visible in any photo; otherwise give a short plain description of the product.
- If a digit is unclear, give your best reading and mention it in notes.
- If no nutrition panel is readable, set is_label to false and the numbers to 0.`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'Server is missing ANTHROPIC_API_KEY' }, 500);

  // Identify the caller from their Supabase session token.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'Not signed in' }, 401);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData.user) return json({ error: 'Not signed in' }, 401);
  const userId = userData.user.id;

  // Daily cap, counted from this user's own usage rows (RLS-scoped).
  const limit = Number(Deno.env.get('DAILY_SCAN_LIMIT') ?? '60');
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await supabase
    .from('ai_scans')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', since);
  if ((count ?? 0) >= limit) {
    return json({ error: `Daily scan limit reached (${limit}). Add the meal manually or try later.` }, 429);
  }

  let body: z.infer<typeof RequestSchema>;
  try {
    body = RequestSchema.parse(await req.json());
  } catch {
    return json({ error: 'Invalid request: expected { images | imageBase64, note? }' }, 400);
  }
  const photos = body.images ?? (body.imageBase64 ? [{ data: body.imageBase64, mediaType: body.mediaType }] : []);
  if (!photos.length) return json({ error: 'Invalid request: no photo' }, 400);
  if (photos.reduce((t, p) => t + p.data.length, 0) > MAX_IMAGE_BASE64_CHARS * 2) {
    return json({ error: 'Those photos are too large together. Try fewer.' }, 413);
  }

  const client = new Anthropic({ apiKey });
  if (body.mode === 'label') return readLabel(client, supabase, userId, photos);
  const ask =
    photos.length > 1 ? `Estimate the nutrition of this meal (${photos.length} photos of it).` : 'Estimate the nutrition of this meal.';
  const userText = body.note?.trim() ? `${ask} Note from me: ${body.note.trim()}` : ask;

  // The conversation so far: the photo, then each earlier estimate and the reply to it.
  const followUps: Anthropic.Beta.BetaMessageParam[] = [];
  for (const t of body.turns ?? []) {
    const prev = ResultSchema.safeParse(t.previous);
    if (!prev.success) return json({ error: 'Invalid earlier estimate in follow-up' }, 400);
    followUps.push({ role: 'assistant', content: [{ type: 'text', text: JSON.stringify(prev.data) }] });
    followUps.push({ role: 'user', content: [{ type: 'text', text: t.reply }] });
  }

  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // If a safety classifier declines, the API retries on a fallback model automatically.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // Opus 5.5 defaults to medium effort; set explicitly. Raise to "high" for
      // more careful estimates, lower to "low" for faster scans.
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: OUTPUT_SCHEMA },
      },
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            ...photos.map(
              (p) => ({ type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } }) as const,
            ),
            { type: 'text', text: userText },
          ],
        },
        ...followUps,
      ],
    });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return json({ error: 'The AI service is busy. Try again in a moment.' }, 503);
    }
    if (err instanceof Anthropic.AuthenticationError) {
      console.error('Anthropic auth failed — check ANTHROPIC_API_KEY');
      return json({ error: 'AI service is misconfigured' }, 500);
    }
    if (err instanceof Anthropic.BadRequestError) {
      console.error('Anthropic rejected request:', err.message);
      return json({ error: 'The photo could not be processed. Try a smaller or clearer image.' }, 400);
    }
    if (err instanceof Anthropic.APIError) {
      console.error(`Anthropic API error ${err.status}:`, err.message);
      return json({ error: 'AI service error. Try again.' }, 502);
    }
    console.error('Unexpected error calling Anthropic:', err);
    return json({ error: 'AI service unreachable. Try again.' }, 502);
  }

  // Record usage (best effort: a logging failure shouldn't lose the user's result).
  const { error: logError } = await supabase.from('ai_scans').insert({
    user_id: userId,
    model: response.model,
    input_tokens: response.usage.input_tokens,
    output_tokens: response.usage.output_tokens,
  });
  if (logError) console.error('Failed to log scan usage:', logError.message);

  if (response.stop_reason === 'refusal') {
    return json({ error: 'The AI declined to analyse this image. Please log it manually.' }, 422);
  }
  if (response.stop_reason === 'max_tokens') {
    return json({ error: 'The AI response was cut off. Try again.' }, 502);
  }

  const text = response.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') return json({ error: 'Empty AI response. Try again.' }, 502);

  let raw: unknown;
  try {
    raw = JSON.parse(text.text);
  } catch {
    console.error('AI output was not valid JSON');
    return json({ error: 'Unexpected AI response. Try again.' }, 502);
  }
  const parsed = ResultSchema.safeParse(raw);
  if (!parsed.success) {
    console.error('Unexpected AI output shape:', parsed.error.message);
    return json({ error: 'Unexpected AI response. Try again.' }, 502);
  }

  return json({ ...parsed.data, model: response.model });
});

/** Label mode: transcribe the nutrition panel into per-100 values and a serving. */
async function readLabel(
  client: Anthropic,
  supabase: SupabaseClient,
  userId: string,
  photos: { data: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' }[],
) {
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // Reading, not judging: low effort is enough and keeps it quick.
      output_config: { effort: 'low', format: { type: 'json_schema', schema: LABEL_SCHEMA } },
      system: LABEL_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            ...photos.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } }) as const),
            { type: 'text', text: photos.length > 1 ? `Read the nutrition label (${photos.length} photos of the same pack).` : 'Read the nutrition label.' },
          ],
        },
      ],
    });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'The AI service is busy. Try again in a moment.' }, 503);
    if (err instanceof Anthropic.BadRequestError) {
      console.error('Anthropic rejected label request:', err.message);
      return json({ error: 'The photo could not be processed. Try a smaller or clearer image.' }, 400);
    }
    console.error('Label read failed:', err instanceof Error ? err.message : err);
    return json({ error: 'AI service error. Try again.' }, 502);
  }

  const { error: logError } = await supabase.from('ai_scans').insert({
    user_id: userId,
    model: response.model,
    input_tokens: response.usage.input_tokens,
    output_tokens: response.usage.output_tokens,
  });
  if (logError) console.error('Failed to log scan usage:', logError.message);

  if (response.stop_reason === 'refusal') return json({ error: 'The AI declined to read this image. Enter the values yourself.' }, 422);
  if (response.stop_reason === 'max_tokens') return json({ error: 'The AI response was cut off. Try again.' }, 502);
  const text = response.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') return json({ error: 'Empty AI response. Try again.' }, 502);
  let raw: unknown;
  try {
    raw = JSON.parse(text.text);
  } catch {
    return json({ error: 'Unexpected AI response. Try again.' }, 502);
  }
  const parsed = LabelSchema.safeParse(raw);
  if (!parsed.success) {
    console.error('Unexpected label output shape:', parsed.error.message);
    return json({ error: 'Unexpected AI response. Try again.' }, 502);
  }
  return json({ ...parsed.data, model: response.model });
}
