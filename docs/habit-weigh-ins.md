# Habit-only weigh-ins

Weighing every day is a habit worth keeping even on days the reading isn't a fair one (later
in the day, after training, food or drink). Each weigh-in has a **Counts for tracking** switch
on the Weight screen (`weigh_ins.official`, on by default; migration
`20270107000000_weigh_in_official.sql`). After 11:00 the screen suggests turning it off.

A habit-only reading:

- is kept and shown: in the Weight screen's list ("Habit only"), on its Journey day
  ("· habit only") and in the day sheet; the day still counts as weighed-in on Today;
- is left out of: the weight trend and chart, your rate and pace, the profile weight that
  drives targets, the burn estimate, Journey changes, start weight, milestones and summary,
  what's written to Apple Health / Health Connect (one already written is taken back out),
  group boards, and the AI coach's context. Coaches' views use the same trend, so it's left
  out there too.

Tap a day in the Weight screen's list to change whether it counts (no need to retype the
weight). `weightTrend` skips habit readings itself (`officialOnly` in `src/lib/weight.ts`).
