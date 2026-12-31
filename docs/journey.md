# Journey

The Journey tab (where the Week tab was) shows your progress as a winding road.

- **Behind you** (solid road with a blue trail): every day with something on it, up to a year back.
- **Compact cards that open:** each day shows its date, one summary line (weight and the main training session, or the day type) and round badges: 🍽 food and 💪 effort ratings, 📣 the coach's verdict, ⏭️ training that didn't happen, each coloured by how it went. Tap a card to open it in place across the screen: the weigh-in and change, training, what didn't happen, day types, calories against the target, the plan phase, the coach's verdict and comment, and a button for more (**Rate & details** for you, **Open day** for a coach). Tap it again to close it. Today starts open. Rows resize as cards open, so the road keeps flowing round them.
- **You are here:** today, with a pulsing marker. The tab opens here, and a "Back to today" button appears once you scroll away.
- **Ahead** (dashed road): days your training plan has sessions on, up to the plan's end, plus days your program or day types plan, up to 4 weeks ahead. Each shows its phase and plan week.
- **The road's shape** (`src/lib/journey-layout.ts`) is built from sections: straights, long sweeps, gentle meanders, tight zig-zags and hairpins. Stops sit at different positions across the width, rows are as tall as their card needs, and the road is a smooth spline between stops. Each card sits on whichever side has room. On narrow phones, stops keep far enough from the centre for a readable card. The shape is seeded from the journey's start date, so it's the same each time you open it.
- **Signposts:** the start (with starting weight), each new month, each plan phase (name, focus, length), every 2 kg from your starting weight, and the plan's finish line.
- **Stop colours:** from the coach's latest verdict if there is one (a comment without a verdict doesn't change the colour). Otherwise from your own ratings: green when everything was on plan, red only when everything was off, and amber for anything in between (e.g. Mostly + Low effort). Training that didn't happen doesn't change the colour.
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

Each opened day has two buttons:

- **Comment** opens a sheet to leave a comment, a verdict, or both. The client is notified and sees it straight away: on that day in their diary, and on their Journey (💬 for a comment, 📣 for a verdict).
- **Open day** goes to that day on the client's screen.

A comment doesn't need a verdict (`day_reviews.verdict` is nullable since migration 20270103000000; a review needs one or both). Group members' screens have no Journey.

## Replies and the conversation about a day

When your coach comments on a day, the opened card on your Journey has a **Reply** button (and **Rate & details** shows **Reply to …**). Replies are ordinary coach messages tagged with that day (`coach_messages.context = { type: 'day', date }`), so they also appear in Messages and notify the coach as usual.

Messages about a day show under the coach's comment on both roads: the latest two on the card, all of them on Rate & details. On the coach's view of your road the main button becomes **Reply** once you're talking about that day (otherwise **Comment**).

## The coach's checklist on the Journey

A coach's expectations and checklist (daily items, items for some days a week, and weekly items) are set on the client's screen or from **📋 Checklist** at the top of their Journey. The client ticks items off on Today, or on Rate & details for any past day.

Each day on the road shows a 📋 badge and a line like "Checklist: 2 of 3 done + 1 more": daily items ticked out of all daily items, plus "some days" items ticked that day. Green when every daily item was done, amber for some, red for none (today stays neutral until it's all done). Days are counted from the first tick onwards; weekly items aren't counted per day. Code: `checklistByDay` in `src/lib/checklist-logic.ts`.

## Did they meet the day's expectations?

When a client has a checklist or expectations, the coach's review card (Comment on the Journey, or the client's screen) lists that day's daily and some-days items with ✓ for what was ticked, then asks **Did … meet the day's expectations?** Yes / Partly / No. It can be sent on its own or with a verdict and comment (`day_reviews.met`). The client is notified ("… checked your day") and sees it in their diary, on Rate & details, and on the Journey ("Coach: Expectations partly met", ☑️ badge).

## Tasks a coach gave in person

Clients can add a checklist themselves (Today or Rate & details: **Add tasks a coach gave you**; Profile: **Tasks from a coach**), for:

- **a coach they're linked with**: saved as that coach's in-person list (`coach_checklists.added_by = 'client'`), beside the coach's own. The coach sees it read-only on the client's screen ("Added by …") and its ticks in reviews and on the Journey.
- **someone not on aCcountable**: saved with the client as the coach (`coach_id = owner_id`) and the name they type. Only the client sees it.

Items work like a coach's: daily, some days a week, or weekly; ticked off on Today, Rate & details and in Ledger; counted on the Journey. Only the client can change or remove these lists; the coach's own list still goes through the coach function.

## Check-in reminders for coaches

On a client's screen, **Remind me to check in** sets a notification on your phone: pick a time (13:00, 18:00, 20:30, 21:30 or your own) and the days (every day, weekdays, or any days you tick). Tapping the notification opens the client's day, ready to comment or give a verdict.

- Reminders are saved in `coach_reminders`, one per coach and client. Only the coach can read or change them, and only while still linked to the client.
- Each of the coach's phones schedules them as repeating local notifications (daily, or weekly per day), whenever the app opens and on every change. A reminder for someone who's no longer a client drops off at the next reschedule.
- The time is the phone's local time. The web app saves the reminder, but only the phone app notifies.
- Code: `src/lib/coach-reminder-logic.ts` (tested in `src/lib/__tests__/coach-reminder.test.ts`), `src/lib/coach-reminders.ts`, `src/lib/coach-reminder-schedule.ts`, `src/app/checkin-reminder.tsx`, `src/components/checkin-reminder-row.tsx`.

Code:

- `src/lib/journey-logic.ts`: what goes on the road.
- `src/lib/journey-rows.ts`: rows from the tables or the coach function, turned into the road's input. Both are tested in `src/lib/__tests__/journey.test.ts`.
- `src/lib/journey.ts`: loading, your own and a client's.
- `src/lib/journey-layout.ts`: the road's shape and card positions, open or closed.
- `src/components/journey-road.tsx`: the road and cards.
- `src/components/journey-view.tsx`: the scrolling road, shared by both screens.
- Screens: `src/app/(tabs)/journey.tsx`, `src/app/client-journey.tsx` and `src/app/journey-day.tsx`.

## Checklist dates

Every checklist (a coach's, or one you added for tasks given in person) has **When**: a From
day and a To day, or **No end date** (quick picks: 1, 4 or 12 weeks). It shows on Today, the
widget, Ledger, the coach's review and the Journey only on days within those dates; the last
day is included. Lists saved before there were dates apply "since it began" until a start date
is picked. Stored as `coach_checklists.starts_on` / `ends_on` (null: no limit that way).
Older app versions don't send dates, and the coach function then leaves them as they were.

