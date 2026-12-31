# The simple version

For someone who only wants to show they're sticking to their plan (a coach keeping themselves
accountable to a client, say) without logging food and calories.

- **Turn it on:** Profile → App → **Simple version**, or **Use the simple version** on Today
  before a profile is set up. It needs no sex, height or weight. Turn it off the same way, or
  with **Use the full app** at the bottom of Today. Nothing is lost either way.
- **Today becomes a check-in:** Eating (On plan / Mostly / Off plan, plus an optional line on
  what you ate) and Training (sessions logged with **Log training**, or imported from Apple
  Health / Health Connect, or **Rest day**, plus an optional note). **Share check-in** saves
  it. A coach's checklist, messages and the people you see still show below.
- **The Plan tab is hidden.** Journey, Community and Profile stay (Week is a screen opened from Journey).
- **Who sees it:** everyone you share with (Profile → Your people). If someone already shares
  with you (your client), **Invite someone** lists them first: one tap shares back, no invite
  needed, and they get a notification. They get a notification
  the first time you check in each day ("Jay checked in · Sat 26 Dec · Eating on plan · Rest
  day"). Editing later doesn't notify again. Tapping it opens your day, where they see the
  check-in, can message you about it and can review the day.
- Support groups see check-ins on your day too.

Each account has its own setting, so with account switching your own account keeps the full
app while a second account uses the simple version.

Stored in `day_checkins` (one row per person per day) and `profiles.simple_mode`; see migration
`20261229000000_simple_checkins.sql`. Viewers read check-ins through the coach and groups
functions (`_shared/diary-view.ts`); the coach function's `checkin` action sends the
notification.
