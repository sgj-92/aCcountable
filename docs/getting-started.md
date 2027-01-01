# Getting started

A welcome pop-up opens once per account on each phone (and on the website), for new and
existing users alike, a moment after the app opens (not while joining from an invite or group
link). It's `src/app/welcome.tsx`, reopened any time from **Profile → Getting started**.

It has a one-minute tour (Today, Plan, Journey, Community) and a **Get set up** checklist.
Each step ticks itself off from what's set up, or can be ticked by hand (tap the circle):

| Step | Done when | Button |
| --- | --- | --- |
| Your details and targets | The profile is complete | Open Profile |
| Simple or full app | Simple is on, or you picked one here (the chips switch it) | – |
| Your check-in reminder (phones) | You've chosen a time or turned it off | Choose a time |
| Connect with your coach | You're connected with anyone | Invite someone |
| Checklists | Any checklist (your coach's or your own) | Add tasks |
| Journey and rating your days | You've rated a day | Open Journey |
| Home-screen widgets (phones) | Ticked by hand | – |
| For coaches: check-in reminders for your clients | Any client reminder | Set a reminder |
| For coaches: expectations and checklists | You've set one for a client | Set expectations |

Logic in `src/lib/setup.ts`; seen flags and hand ticks are kept on the phone
(`welcome-seen:<user>`, `setup-marks:<user>`).

## Your check-in reminder

The reminder to check in and close the day used to be fixed at 9:30 the next morning. Its time
is now yours to choose (**Check-in reminder** sheet, `src/app/my-reminder.tsx`), or off:

- A morning time (before 12:00) goes off the next morning if the day before is still open
  ("Yesterday's still open").
- An afternoon or evening time goes off that day while it's still open ("Time to check in").

It's kept on the phone (`day-reminder-time`) and rescheduled whenever Today opens.
