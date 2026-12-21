// Ledger's Food Plan ("08:00 Breakfast: 3 eggs, 2 slices sourdough, coffee"): one Claude call
// for the day's new or changed lines, each line becoming a planned meal with its foods,
// amounts and nutrition per 100 g, so a tap logs them in aCcountable.

import Anthropic from '@anthropic-ai/sdk';

import { normalizeReadLine, type FoodPlanLine, type ReadLine } from './logic.ts';

const MODEL = 'claude-opus-5-5';

const SYSTEM_PROMPT = `You read the meals a person has planned in their day planner and turn each line into foods for their calorie-tracking app, where they will tick them off as they eat. They are an active adult in the UK who is losing weight while training.

Each line is one meal. For each line return:
- id: the line's id, exactly as given.
- name: the meal's name as the person wrote it ("Breakfast", "Post-padel", "Dinner"), short and tidy. If the line names no meal, name it from the food or time of day ("Breakfast", "Lunch", "Snack", "Dinner").
- time: the time written on the line as "HH:MM" (24-hour), or "" when there is none.
- foods: every food and drink on the line, each with:
  - name: short and tidy, in the person's words (keep brands), e.g. "Sourdough toast".
  - grams: the amount they plan to eat, in grams (ml for drinks counts as grams). Use the amount written; otherwise a typical UK portion.
  - unit_name and unit_g: for countable foods ("egg", "slice", "scoop", "bar"), the unit's name (singular) and the grams in one; otherwise "" and 0.
  - kcal_100g, protein_100g, carbs_100g, fat_100g: per 100 g, from standard references (USDA FoodData Central, UK supermarket and chain labels when a product or shop is named), consistent with each other (4/4/9 kcal per gram).

Water, black coffee and plain tea are 0 kcal; leave them out unless milk or sugar is mentioned. If a line has no food, return it with no foods.`;

const FOOD = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'grams', 'unit_name', 'unit_g', 'kcal_100g', 'protein_100g', 'carbs_100g', 'fat_100g'],
  properties: {
    name: { type: 'string' },
    grams: { type: 'number' },
    unit_name: { type: 'string' },
    unit_g: { type: 'number' },
    kcal_100g: { type: 'number' },
    protein_100g: { type: 'number' },
    carbs_100g: { type: 'number' },
    fat_100g: { type: 'number' },
  },
} as const;

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['meals'],
  properties: {
    meals: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'name', 'time', 'foods'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          time: { type: 'string' },
          foods: { type: 'array', items: FOOD },
        },
      },
    },
  },
} as const;

export interface PlanRead {
  lines: ReadLine[];
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export async function readFoodPlan(apiKey: string, lines: FoodPlanLine[]): Promise<PlanRead> {
  const userText = `Lines:\n${lines.map((l) => JSON.stringify({ id: l.id, time: l.time, text: l.text })).join('\n')}`;
  const client = new Anthropic({ apiKey });
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 12000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    // Recalling typical portions and nutrition values doesn't need deep reasoning.
    output_config: { effort: 'low', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userText }],
  });
  if (response.stop_reason === 'refusal') throw new Error('The AI declined these lines');
  const text = response.content.find((b) => b.type === 'text');
  if (!text || text.type !== 'text') throw new Error('Empty AI response');
  const raw = JSON.parse(text.text) as { meals?: Record<string, unknown>[] };
  return {
    lines: (raw.meals ?? []).map((m) => normalizeReadLine(m, lines)).filter((m): m is ReadLine => !!m),
    model: response.model,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
}
