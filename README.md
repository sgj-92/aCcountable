# aCcountable

A calorie tracker for iOS and Android that **sets each day's target from the training you have planned**. You can log meals by **weighing food from a database**, **scanning a barcode**, or **taking a photo** for Claude's vision model to estimate.

- **Today:** calories left, protein/carbs/fat bars, the day's sessions, and meals. Snap a photo, or add food from search, a barcode or by hand.
- **Food search:** whole foods come from USDA FoodData Central (lab-analysed, per 100 g). Branded and packaged foods come from Open Food Facts, the open database MacroFactor also uses for barcodes. Pick a food, type the weight in grams, and calories and macros scale to match. Weighed entries remember their weight, so you can reopen one and re-weigh it, or re-log it from Recent.
- **Adapts to your day and week:**
  - Every week (Mon–Sun) has a calorie budget. When a day goes over or under, the remaining days adjust to keep the week on budget: at most 400 kcal less per day, never below BMR, and at most 200 kcal given back for under-eating.
  - A day with nothing logged counts as untracked, not as zero eaten.
  - Add an unplanned session and that day's target rises (mostly as carbs).
- **WHOOP-based burn estimates:**
  - Import your WHOOP data export (Profile → WHOOP history), either the .zip or workouts.csv. Session estimates then use your own median burn rate per activity.
  - After a session, enter WHOOP's calories, or re-import and planned sessions are matched and confirmed automatically.
  - WHOOP totals include resting burn for that time, which the base target already covers, so that part is subtracted.
- **Weigh-ins:** log your weight and the app shows a smoothed trend, your weekly rate against your goal, and a chart. Your profile weight follows the trend.
- **On track?** Today lists warnings and nudges: over today's target, week finishing over budget, losing slower or faster than planned, sessions to confirm, time to weigh in.
- **Meal planner (Plan tab):** list what you're eating today, by meal and without amounts, e.g. "oats, whey, blueberries / chicken, rice, broccoli, olive oil". Claude supplies each food's nutrition per 100 g and a realistic portion range. The app's solver then works out the grams of each that hit your calorie and macro targets, usually within 1%. Weigh as you go: log what you actually ate, and the rest of the day re-balances around it. You can fix an amount ("always 2 eggs"), change a food's portion range, or swap in exact values from the food database.
- **Barcode scanning:** point the camera at a packaged food. The app looks it up in Open Food Facts first, then USDA's branded foods.
- **Week:** plan sessions for each day, see each day's target and what you ate, and check your week against plan. "Copy last week's training" repeats a regular schedule.
- **Photo scan:** Claude lists every item on the plate with portion, grams, kcal, macros and a confidence level. Everything is editable, and "How much did you eat?" (¼–2×) scales the whole plate before you save.
- **Profile:** body stats, daily activity outside training, goal (lose/maintain/gain, kg per week), protein g/kg, fat %, and training eat-back %.

Built with Expo (SDK 58, Expo Router) and Supabase (Postgres + Auth + Edge Functions). The Anthropic API key stays on the server inside a Supabase Edge Function. It never ships in the app.

## How targets are calculated

```
daily target = base + training
base         = BMR (Mifflin-St Jeor) × lifestyle factor ± goal adjustment
training     = Σ sessions: (MET − 1) × weight kg × hours × eat-back %
```

- **Lifestyle factor** covers activity *outside* training only (1.2 sedentary to 1.5 physical job), so sessions aren't counted twice.
- **Goal adjustment** = rate × 7700 kcal/kg ÷ 7 (e.g. 0.5 kg/week = 550 kcal/day). Base never drops below BMR. The app tells you when that cap kicks in.
- **MET − 1** subtracts the resting burn that BMR already counts. METs come from the Compendium of Physical Activities for 10 activity types × 3 intensities.
- **Watch override:** enter a session's "active calories" and it replaces the estimate.
- **Macros:** protein = g/kg × weight. Fat = fat % of the *base* target, so it stays the same every day. Carbs make up the rest, which means **extra training calories go almost entirely to carbs**.

All of this lives in [`src/lib/nutrition.ts`](src/lib/nutrition.ts) as pure functions with unit tests.

## Project layout

```
src/app/                 Expo Router screens
  (tabs)/index.tsx       Today
  (tabs)/plan.tsx        Meal planner: foods → amounts that hit the day's targets
  (tabs)/week.tsx        Week planner
  plan-item.tsx          Log / fix / edit a planned food
  (tabs)/profile.tsx     Profile + target settings
  scan.tsx               Photo → AI estimate → review → log
  food.tsx               Search / barcode → weigh in grams → log; manual entry; edit
  training.tsx           Add/edit a training session
  sign-in.tsx
src/lib/
  nutrition.ts           Calorie/macro engine (pure, tested)
  targets.ts             Maps a stored profile + sessions onto the engine
  api.ts                 Supabase data access
  scan.ts                Image downscale + Edge Function call
  foods.ts               Food search / barcode calls + gram scaling
  planner.ts             Solver: grams per food to hit kcal/protein/carbs/fat (pure, tested)
  weekly.ts              Weekly budget balancing (pure, tested)
  weight.ts              Weight trend, weekly rate, pace vs goal (pure, tested)
  whoop.ts               WHOOP export parsing, personal burn rates, session matching (pure, tested)
  insights.ts            "On track?" warnings (pure)
  adaptive.ts            Loads a week and computes balanced targets, trend and insights for every screen
  plans.ts               Meal plan data + plan-day call
src/components/
  food-search.tsx        Search box, barcode button, results
  barcode-scanner.tsx    Camera barcode reader
supabase/
  migrations/            Schema + row level security
  functions/analyze-food Edge Function that calls Claude
  functions/food-search  Edge Function: USDA + Open Food Facts search and barcode lookup
  functions/plan-day     Edge Function: Claude turns a food list into per-100 g values + portion ranges
  functions/tests/       Deno tests, using saved real API responses as fixtures
```

## Setup

### 1. Install

```bash
npm install
```

### 2. Create the Supabase project

1. Create a project at [supabase.com](https://supabase.com/dashboard).
2. Copy `.env.example` to `.env` and fill in the **Project URL** and **publishable key** from *Project Settings → API Keys*.
3. Optional: under *Authentication → Sign In / Providers → Email*, turn off **Confirm email** so you can sign in straight away.

### 3. Deploy the database and AI function

Install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) (or put `npx` in front of each command), then:

```bash
supabase login
```

```bash
supabase link --project-ref YOUR-PROJECT-REF
```

```bash
supabase db push --remote
```

```bash
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
```

```bash
supabase secrets set USDA_API_KEY=your-data-gov-key
```

```bash
supabase functions deploy analyze-food
```

```bash
supabase functions deploy food-search
```

```bash
supabase functions deploy plan-day
```

You can get an Anthropic API key at [platform.claude.com](https://platform.claude.com). Get a free USDA key at [api.data.gov/signup](https://api.data.gov/signup/). It takes a minute and allows 1,000 requests an hour. Without one, the function falls back to the shared `DEMO_KEY`, which runs out after a few searches. Search still works then, but returns Open Food Facts results only.

Optionally, Open Food Facts asks apps to identify themselves. You can set `supabase secrets set OFF_USER_AGENT="aCcountable/1.0 (you@example.com)"`. Each user is capped at 60 scans per rolling 24 hours. Change that with `supabase secrets set DAILY_SCAN_LIMIT=100`. Every scan is logged in the `ai_scans` table with its token counts, so you can watch the cost.

### 4. Run on your phone

The app uses native modules (camera, image picker), so use a development build:

```bash
npx expo run:android
```

```bash
npx expo run:ios
```

`run:ios` needs a Mac with Xcode. Without one, build in the cloud with EAS:

```bash
npx eas-cli@latest build --profile development --platform ios
```

### 5. Ship to TestFlight / Play

`app.json` uses the bundle ID `com.sgj92.accountable`. Change it if you want something else.

```bash
npx eas-cli@latest build --profile production --platform ios
```

```bash
npx eas-cli@latest submit --platform ios
```

```bash
npx eas-cli@latest build --profile production --platform android
```

## Development

```bash
npm test
```

```bash
npm run test:functions
```

`test:functions` needs [Deno](https://deno.com).

```bash
npm run typecheck
```

```bash
npx expo lint
```

## AI details

- Model: `claude-opus-5-5` with structured outputs (a JSON schema), so the response always parses. The function then validates it again with Zod.
- Server-side refusal fallback is on: if a safety classifier declines an image, the API retries on a fallback model in the same call.
- Effort is set to `medium`. In `supabase/functions/analyze-food/index.ts`, raise it to `high` for more careful estimates or lower it to `low` for faster, cheaper scans.
- Photos are downscaled to at most 1280 px JPEG on the phone before upload. They are **not stored** anywhere.
- The note field ("200 g chicken, cooked in 1 tbsp oil") counts for more than the photo. It's the easiest way to sharpen an estimate.

## Training log

Plan tab → Training → **Training log** keeps sessions you do on your own, set by set.

- Start an empty workout, start a session from your plan (its exercises come in pre-filled), or add a workout the AI coach suggests ("Add to my training log" under its reply).
- Each set is filled in from your last time (the heaviest working weight). Tick a set and a rest timer starts. Set it with ··· → Rest between sets. You can mark warm-ups and RPE, and new records are flagged.
- Tap an exercise's name for its history: records, a trend line of estimated 1-rep max, and every time you did it.
- The **?** beside an exercise finds a demonstration video on YouTube (`supabase/functions/exercise-demo`). Each exercise is looked up once and cached for everyone (`exercise_demos`). Without setup, Claude searches YouTube and every pick is checked to exist. Optionally, set a YouTube Data API key for faster, better-ranked results: `supabase secrets set YOUTUBE_API_KEY=...`. Each user can look up 25 new exercises a day (`DAILY_DEMO_LIMIT`).
- Finishing a workout logs it as training for the day, so your calorie targets count it, and marks the plan session done.

## Ideas for next steps

- Import workouts from Apple Health / Health Connect, so planned sessions get swapped for actual burn
- Weight log with adaptive TDEE (adjust targets from your real weight trend)
- Saved meals and recipes (combine weighed ingredients into a recipe with per-100 g values)
- Sync training plans from a calendar
