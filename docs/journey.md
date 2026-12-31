# Journey

The Journey tab (where the Week tab was) shows your progress as a winding road.

- **Behind you** (solid road with a blue trail): every day with something on it, up to a year back.
- **Compact cards that open:** each day shows its date, one summary line (weight and the main training session, or the day type) and round badges: 🍽 food and 💪 effort ratings, 📣 the coach's verdict, ⏭️ training that didn't happen, each coloured by how it went. Tap a card to open it in place across the screen: the weigh-in and change, training, what didn't happen, day types, calories against the target, the plan phase, the coach's verdict and comment, and a button for more (**Rate & details** for you, **Open day** for a coach). Tap it again to close it. Today starts open. Rows resize as cards open, so the road keeps flowing round them.
- **You are here:** today, with a pulsing marker. The tab opens here, and a "Back to today" button appears once you scroll away.
- **Ahead** (dashed road): days your training plan has sessions on, up to the plan's end, plus days your program or day types plan, up to 4 weeks ahead. Each shows its phase and plan week.
- **The road's shape** (`src/lib/journey-layout.ts`) is built from sections: straights, long sweeps, gentle meanders, tight zig-zags and hairpins. Stops sit at different positions across the width, rows are as tall as their card needs, and the road is a smooth spline between stops. Each card sits on whichever side has room. On narrow phones, stops keep far enough from the centre for a readable card. The shape is seeded from the journey's start date, so it's the same each time you open it.
- **Signposts:** the start (with starting weight), each new month, each plan phase (name, focus, length), every 2 kg from your starting weight, and the plan's finish line.
- **Stop colours:** green, amber or red from the coach's latest verdict; without one, from your own ratings.
- **Rate & details** lets you rate your food and effort (On plan / Mostly / Off plan, Full / Some / Low effort). Ratings are stored in `day_checkins` (`eating`, and `effort`, added in migration 20270101000000). Nobody is notified. The day sheet also shows the coach's comments and planned sessions (tap one to open it), and opens that day's diary.
- **Week** is now a screen: the This week button at the top of Journey, or the week strip on Today.

## Training that didn't happen

Planned training can be marked **Didn't happen** instead of deleted, so it stays on the record:

- **A session on a day** (from a day type, a program or added by hand): open it from Today's Training tile and tap **Didn't happen** (under "How did it go?", for today or earlier, until it's confirmed). It stays on the day, crossed out, adds nothing to the day's target, and drops out of the "confirm your training" prompts, watch matching, the widget and Ledger. **It happened after all** undoes it. **Delete session** still removes it completely (e.g. added by mistake). Stored as `training_sessions.missed` (migration 20270102000000).
- **A training plan session:** the plan's **Didn't happen** button (it was "Skipped") sets its status to skipped; **Put it back in the plan** undoes it.

Both show as ⏭️ "Didn't happen" on the Journey, in Week, Share your day and the day sheet. Your coach sees them on your day and on your Journey; the AI coach is told about them too, and group members don't count them as training.

## For coaches

On a client's screen, **Journey** (top right) opens their road. It's read-only, coming from the `coach` function's `journey` action:

- It checks the coach link first.
- Nothing before the date the client shares from is shown (a note under the stats says when that is).
- Of the coach verdicts, it includes only your own.

Tapping **Open day** on a day goes to that day on the client's screen, where you can review it. Group members' screens have no Journey.

Code:

- `src/lib/journey-logic.ts`: what goes on the road.
- `src/lib/journey-rows.ts`: rows from the tables or the coach function, turned into the road's input. Both are tested in `src/lib/__tests__/journey.test.ts`.
- `src/lib/journey.ts`: loading, your own and a client's.
- `src/lib/journey-layout.ts`: the road's shape and card positions, open or closed.
- `src/components/journey-road.tsx`: the road and cards.
- `src/components/journey-view.tsx`: the scrolling road, shared by both screens.
- Screens: `src/app/(tabs)/journey.tsx`, `src/app/client-journey.tsx` and `src/app/journey-day.tsx`.
