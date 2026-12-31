# Home-screen widgets

aCcountable has three home-screen widgets. Add any of them, as many as you like, side by side
(they share one layout, `src/widgets/macros.*.tsx`, and each is told its view):

- **Macros**: today's calories, protein, fat and carbs against the day's targets, with a bar
  for each.
- **Today**: calories left (or over, in red), the day's training (logged sessions marked
  "done", then the training plan's sessions still to do; "Rest day" when there's nothing),
  water against your goal, and "Week 3 of 12 · Day 19" when you're on a training plan (the
  date otherwise). The medium size adds protein, fat and carbs and up to three sessions; the
  Lock Screen shows calories left, the first session and water.

- **Checklist**: today's items from your coaches' checklists (and ones you added for tasks
  given in person), daily and some-days items first, with "2 of 5" done. Up to four show; the
  rest are "+N more in the app". The Lock Screen shows the count and the next item to do.
  - **iPhone (iOS 17+):** tap an item to tick it off (or untick it) right on the widget. The
    widget keeps the tick, and the app saves it the next time it opens (or comes back to the
    front): `show()` reads ticks queued on the widget (`queued`, "<ref>|1"), hands them to
    `onTicks`, which saves them, and keeps them shown until the checklist reloads.
  - **Android:** shows the items and what's done; tick them off in the app. (The app can't read
    back taps made on an Android widget while it isn't running.)

Each widget's layout is handed over by the app when it starts, so changes to a layout arrive
with an over-the-air update. Adding a widget (a new entry in `app.json`) needs a new build;
the deploy workflow starts one when the native fingerprint changes. Before there were three
widgets, the one Macros widget had a view picked in Profile; on builds with three widgets the
Macros widget always shows macros.

Water is logged on Today (the Water card: +250 ml, +500 ml, −250). Tap the total to change the
daily goal (1.5–4 L; 2.5 L to start).

It's built with `expo-widgets`:

- `src/widgets/macros.ios.tsx`: iOS (SwiftUI). Small and medium home-screen sizes, plus a
  Lock Screen size (calories and a bar, then P · F · C).
- `src/widgets/macros.android.tsx`: Android (Jetpack Compose / Glance). A resizable 2×2
  widget.
- `src/widgets/macros.tsx`: web, does nothing.

Today updates the widget whenever what you've eaten or the targets change. At midnight the
widget shows a fresh day (nothing eaten, targets "– / –") until the app is next opened.
On iOS that happens on its own; on Android, when the system redraws the widget.

## Adding it

- **iPhone:** long-press the home screen → **Edit** → **Add Widget** → search
  **aCcountable** → swipe between Macros, Today and Checklist.
- **Android:** long-press the home screen → **Widgets** → **aCcountable** → Macros, Today or
  Checklist.

## One-time iOS setup (from a Mac)

On iOS a widget is an app extension with its own signing and an App Group shared with the
app. That signing has to be created once while signed in to Apple, which the GitHub
workflow can't do. Until it exists, the workflow's iOS build step fails with a warning;
Android carries on. Run one build from the Mac's Terminal:

```bash
git clone https://github.com/sgj-92/aCcountable.git && cd aCcountable
```

```bash
git checkout claude/keen-sagan-zqk0hi && npm ci
```

```bash
npx eas-cli@latest build --platform ios --profile production --auto-submit
```

Sign in to Expo and to your Apple account when asked, and say **yes** to letting EAS manage
the credentials. It sets up signing for the app and the widget, registers the App Group,
builds, and sends the build to TestFlight. After that, GitHub's builds and over-the-air
updates work as before.
