# aCcountable ⇄ Ledger sync

Two-way sync between aCcountable (calories, training load, meal plans) and Ledger (Shaun's
day-planning app). One owner on each side, one day at a time.

## Who owns what

| Data | Direction | Source of truth |
|---|---|---|
| Planned training (type, start time, duration) | both ways | whichever app last changed it |
| Food Plan typed in Ledger (one line per meal) | Ledger → aCcountable | Ledger: its plan replaces the day type's meals; the day type still sets the target |
| Meals: name, suggested time, foods, kcal, done | aCcountable → Ledger | aCcountable (meals from Ledger's Food Plan carry the line's id) |
| Day type | set in aCcountable | you, else your program, else the day's training (padel → Padel day) |
| Meal ticked done in Ledger | Ledger → aCcountable | Ledger's tick logs the planned foods in aCcountable |
| Food typed in Ledger | Ledger → aCcountable (additions only) | aCcountable: logged once per ref; edits and deletions happen in aCcountable |
| Day's nutrition (eaten, targets, macros, food diary, day type) | aCcountable → Ledger | aCcountable |
| Day's carb level (Ledger's Nutrition Plan) | aCcountable → Ledger | aCcountable, on days Shaun leaves to it |
| Weight for the day | both ways | whichever app last changed it |
| Coaches' checklist (items, done) | aCcountable → Ledger | aCcountable: coaches set it there |
| Checklist item ticked in Ledger | Ledger → aCcountable (ticks only) | aCcountable: unticking happens in aCcountable |

Nothing is written unless something differs, so the echo of a change comes back as a no-op
and the two apps never ping-pong.

## Transport

Each side exposes one HTTPS endpoint that accepts `POST` with a JSON body and two headers:

- `x-sync-timestamp`: milliseconds since the epoch, as a string
- `x-sync-signature`: `sha256=<hex>`, the HMAC-SHA256 of `"<timestamp>.<raw body>"` with the shared secret

Reject anything whose signature doesn't match or whose timestamp is more than 5 minutes from
now (`401`). Return `2xx` once the day is applied.

- **aCcountable's endpoint:** `https://<supabase-project>.supabase.co/functions/v1/ledger-sync`
  (secrets `LEDGER_SYNC_SECRET`, `LEDGER_SYNC_URL` set on the Supabase project).
- **Ledger's endpoint:** a Firebase HTTPS function (e.g. `accountableSync`) holding the same secret.

## aCcountable → Ledger: one day

Sent whenever the day changes in aCcountable (debounced; unchanged days are skipped).

```json
{
  "v": 1,
  "origin": "accountable",
  "date": "2026-11-24",
  "carbLevel": "high",
  "training": [
    { "ref": "acc:session:7f3c…", "type": "padel", "title": "Padel", "startTime": "18:00", "durationMin": 90 },
    { "ref": "ledger:2026-11-24:resistance", "type": "resistance", "title": "Strength", "startTime": "07:00", "durationMin": 45 }
  ],
  "meals": [
    {
      "ref": "acc:meal:2026-11-24:lunch",
      "name": "Meal 2",
      "time": "16:00",
      "tag": "pre",
      "kcal": 620,
      "done": false,
      "foods": [
        { "name": "Chicken breast", "amount": "180 g", "kcal": 216, "done": false },
        { "name": "Basmati rice (dry)", "amount": "100 g", "kcal": 350, "done": false }
      ],
      "planned": [{ "planItemId": "…", "grams": 180 }],
      "planLineId": "m-8k2"
    }
  ],
  "nutrition": {
    "eatenKcal": 1204, "proteinG": 96, "carbsG": 140, "fatG": 31,
    "targetKcal": 2400, "targetProteinG": 180, "targetCarbsG": 270, "targetFatG": 67,
    "dayType": "Padel day",
    "diaryOnly": false,
    "diary": ["Meal 1: Eggs · 2 eggs · 100 g (143 kcal)"]
  },
  "weightKg": 98.3,
  "steps": 10412
}
```

- `carbLevel` sets Ledger's Nutrition Plan on days marked "TBD by aCcountable" (or left unset):
  `"low"` on a rest day; `"normal"` when training, or carbs up to 30% above a rest day's; `"high"`
  above that. `null` on a diary-only day or with no target. aCcountable has no whole-day fast,
  so it never sends `"fasting"`.
- `training.type` is one of Ledger's types: `padel`, `resistance`, `cardio`, `hiit`, `yoga`.
  (aCcountable maps tennis → padel; strength → resistance; run, cycle, swim, row, walk and
  sport → cardio.) `startTime` is `"HH:MM"` or `null`.
- `training.ref` is `acc:session:<id>` for sessions made in aCcountable; sessions that came from
  Ledger come back with Ledger's own ref.
- `meals.tag` is `"pre"` / `"post"` (before / after training) or `null`; `time` may be `null`.
- `meals.planned` is for aCcountable's bookkeeping; Ledger can ignore it.
- `meals.planLineId` (only on meals that came from Ledger's Food Plan) is the id of that line.
  Ledger merges the meal onto the line: the line keeps its id, text and tick and gains ref, name,
  time, tag, kcal, foods and `accLinked: true`, so ticking it sends the ref in `mealsDone` (not the
  line again as food). Ledger's own lines are never replaced; a `planLineId` that matches no line
  is dropped unless the meal is done. On a day with a Ledger Food Plan,
  aCcountable sends only those meals and meals with food already logged, no day-type meals.
- `nutrition` is `null` when there's nothing to report; `weightKg` is `null` when not logged that day.
- `steps` is the day's step count from Health (as saved in `daily_steps`), or `null` with none.
  The server fills it in on every send, so an older count is never sent from a screen opened
  earlier. After a Health sync, the app sends the dates whose count changed
  (`{ action: "steps", dates }`). The server sends each date it has sent Ledger before again,
  with the new count. A day never sent goes whole when it's next opened. Once Ledger takes
  `"stepsOnly": true` (switched on with `STEPS_ONLY_LIVE` in the function, after Ledger's
  accountableSync is deployed), a day never sent also gets its steps straight away, as a day with
  `stepsOnly: true` (Ledger reads only `steps` from it). That day isn't kept as the day last sent. Today goes again
  each time its count rises. Ledger takes 0–200,000, replaces the day's Steps record, and
  leaves it alone for `null`. Steps only go from aCcountable to Ledger.
- `checklist` (only on days with any items; left out otherwise) is what Shaun's coaches expect
  of him for the day:

  ```json
  "checklist": [
    { "ref": "acc:check:<coachId>:k3f9a1:2026-11-24", "title": "10k steps", "cadence": "daily", "done": false, "from": "Jay" },
    { "ref": "acc:check:<coachId>:g7m2q4:2026-11-24", "title": "Gym session", "cadence": "days", "done": false, "from": "Jay", "daysPerWeek": 3, "weekDone": 2 },
    { "ref": "acc:check:<coachId>:p2x7c0:2026-11-23", "title": "Weigh in twice", "cadence": "weekly", "done": true, "from": "Jay" }
  ]
  ```

  Daily items belong to the day. `"days"` items are a number of days a week (`daysPerWeek`, 2–6):
  ticked per day like a daily item, with `weekDone` the days ticked so far that week (show it as
  "2 of 3 days this week"). Weekly ones belong to the week (Monday to Sunday: the date in the ref
  is that Monday), so the same weekly ref is sent with every day of the week. Show each as a
  tickable task with who set it; replace the day's list with each send (items can be added,
  renamed or removed by the coach). Ticking one in Ledger sends its ref in `checklistDone`.

## Ledger → aCcountable: one day

Sent when Ledger's plan for the day changes (training, Food Plan, meal ticks) or a weigh-in is logged.

```json
{
  "v": 1,
  "origin": "ledger",
  "date": "2026-11-24",
  "training": [
    { "ref": "acc:session:7f3c…", "type": "padel", "startTime": "19:00", "durationMin": 60 },
    { "ref": "ledger:2026-11-24:yoga", "type": "yoga", "startTime": null, "durationMin": 30 }
  ],
  "mealsDone": ["acc:meal:2026-11-24:lunch"],
  "weightKg": 98.0,
  "diaryAdded": [{ "ref": "ledger:diary:2026-11-24:k3f9", "text": "2 eggs and toast" }],
  "foodPlan": [
    { "id": "m-8k2", "text": "Breakfast: 3 eggs, 2 slices sourdough, coffee", "time": "08:00", "done": false },
    { "id": "m-9q1", "text": "Post-padel: chicken wrap, banana", "time": null, "done": false }
  ]
}
```

- `training` is the **full** list of the day's planned training in Ledger. For sessions that came
  from aCcountable, keep and send back their `acc:session:…` ref; for Ledger's own, use
  `ledger:<date>:<type>`.
- aCcountable adds Ledger's new sessions, applies changes to time, length and type, and removes
  Ledger's sessions that disappear from the list (unless their burn was confirmed). It never
  deletes its own sessions because of a Ledger change.
- `mealsDone` lists the refs of aCcountable meals ticked done in Ledger (not lines ticked before
  they had a ref, which Ledger logged in its own diary); aCcountable logs that meal's planned
  foods at the amounts it last sent.
- `weightKg` is the day's weigh-in in Ledger, or `null`.
- `checklistDone` (optional) lists the refs of checklist items ticked done in Ledger. aCcountable
  ticks each one it last sent as not done (for a coach still linked). Like meals, only ticks
  are taken: unticking happens in aCcountable, and comes back to Ledger with `done: false`.
- `diaryAdded` (optional) is food Shaun typed in Ledger, additions only. aCcountable:
  - logs each `ref` once (`ledger:diary:<date>:<id>`, stored as the entry's `source_ref`
    under a unique index), so sending a line again does nothing;
  - works out the calories and macros from the words (one AI call for the day's new lines),
    one food entry per line, named in the person's words, with the amounts assumed as the
    serving;
  - files it under the meal the line names, else what the food suggests, else the time it
    arrived (in `LEDGER_TIMEZONE`, default Europe/London), and records that time as when
    it was eaten;
  - replies with an error when the calories can't be worked out (AI unavailable or the daily
    AI limit reached), so Ledger keeps the lines and sends them again;
  - sends the day straight back with the new foods in their meal, the totals and the diary,
    when it has sent that day before (otherwise the app sends the whole day when next opened).

  Changing or deleting one of these entries is done in aCcountable, and Ledger gets the
  result through the diary as usual.
- `foodPlan` is Ledger's own Food Plan for the day: every line Shaun typed (not meals that came
  from aCcountable), in plan order, at most 20, each `{ id (≤60), text (≤300), time, done }`.
  Lines already merged with an aCcountable meal are included (with Shaun's text), so aCcountable
  matches lines by `id`, never by whether they carry a ref. A plain-string line's id is
  `<date>_m<index>`; `time` is the text's leading `HH:MM`, else the line's time. Ledger always
  sends it: `[]` means no Food Plan that day; a missing field (an older Ledger) changes nothing.
  aCcountable:
  - makes each line still to eat (`done: false`) a planned meal, filling the meal slots in time
    order (else the order written), one line per meal (at most six). Each is named by its place in
    the Food Plan: Meal 1, Meal 2… (ticked lines count too). Only a time written in Ledger
    (`time`) is used; none is guessed. A meal partly eaten keeps its slot;
  - handles one send of a day's Food Plan at a time (`ledger_plan_locks`): a second send waits
    up to ~40 s for the first, so the same foods aren't added twice;
  - reads each new or changed line once (one AI call for the day's new lines) into its foods,
    with amounts and nutrition per 100 g. A line whose id and text haven't changed isn't read
    again; when it can't be read (AI unavailable, daily limit), aCcountable replies with an
    error and reads it on the next send;
  - when the lines change and any is still to eat, Ledger's plan wins: the day's other planned
    foods not yet eaten (such as the day type's meals) go. Foods already eaten stay, and foods
    added in aCcountable afterwards stay until the plan in Ledger changes again. The day type
    still sets the calorie target, and the planner doesn't resize Ledger's amounts;
  - for a ticked line: one already merged with a meal keeps that meal (name, time, link), as its
    tick logged the meal's foods through `mealsDone`; one ticked before it was merged plans
    nothing (Ledger logged it in its diary, and leaves it out of `mealsDone`);
  - removes the meals of lines deleted in Ledger.

  On Today these show as the **Food plan**: each meal with its time, foods and a
  button (*Log*) that logs them all at the planned amounts and times (tap a food to change its amount first).

## Day type from training

Training on a day (from Ledger or logged in aCcountable) picks its day type: each session's kind
(padel, resistance, cardio, hiit, yoga) matches the day type that covers it best, so padel plus
a gym session makes a Padel + Strength day. It applies to today and days ahead that you haven't
picked a day type for yourself; your program's day types give way to the training actually
planned. If the training is removed from a day that training set, it goes back to your rest day
type. Sessions a day type added itself don't count. This runs in the app when the day is opened,
and the result goes to Ledger as usual (`nutrition.dayType`, `carbLevel`).

## Loop safety

Both sides compare before writing. Applying a day that matches what's already stored changes
nothing, so it triggers no outgoing sync.
