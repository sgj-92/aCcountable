# Journey

The Journey tab (where the Week tab was) shows your progress as a winding road.

- **Behind you** (solid road with a blue trail): every day with something on it, up to a year back. Each stop shows the weigh-in (and the change since the last one), training (a training log title, or the activity), any planned session you missed, calories eaten against the target, your coach's verdict, and how you rated your food and effort.
- **You are here:** today, with a pulsing marker. The tab opens here, and a "Back to today" button appears once you scroll away.
- **Ahead** (dashed road): days your training plan has sessions on, up to the plan's end, plus days your program or day types plan, up to 4 weeks ahead. Each shows its phase and plan week.
- **The road's shape** (`src/lib/journey-layout.ts`) is built from sections: straights, long sweeps, gentle meanders, tight zig-zags and hairpins. Stops sit at different positions across the width, rows are as tall as their card needs, and the road is a smooth spline between stops. Each card sits on whichever side has room. On narrow phones, stops keep far enough from the centre for a readable card. The shape is seeded from the journey's start date, so it's the same each time you open it.
- **Signposts:** the start (with starting weight), each new month, each plan phase (name, focus, length), every 2 kg from your starting weight, and the plan's finish line.
- **Stop colours:** green, amber or red from the coach's latest verdict; without one, from your own ratings.
- **Tap a day** to rate your food and effort (On plan / Mostly / Off plan, Full / Some / Low effort). Ratings are stored in `day_checkins` (`eating`, and `effort`, added in migration 20270101000000). Nobody is notified. The day sheet also shows the coach's comments and planned sessions (tap one to open it), and opens that day's diary.
- **Week** is now a screen: the This week button at the top of Journey, or the week strip on Today.

Code: `src/lib/journey-logic.ts` (what goes on the road; tested in `src/lib/__tests__/journey.test.ts`), `src/lib/journey.ts` (loading), `src/components/journey-road.tsx` (the road), `src/app/(tabs)/journey.tsx`, `src/app/journey-day.tsx`.
