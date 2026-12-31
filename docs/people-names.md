# Names for your people

People who haven't set their own name show as their email address. Anyone can give the people
they're connected with their own name for them: **Your people → Manage → Rename…** (Profile
or Community). Only you see it. "Use their own name" goes back to theirs.

Your name for someone is used in:

- Your people, check-in reminders, and the coach picker on Tasks from a coach.
- Chat titles, their diary and their Journey (for coaches).
- Coach comments and reviews on Today, Rate & details and your Journey.
- Checklists from them (Today, the widget).
- Group members, on the group board and its lists.
- Push notifications from them: the coach function swaps the sender's name for the
  recipient's own name for them (`withRecipientsName` in `_shared/diary-view.ts`).

Stored in `nicknames` (owner_id, person_id, name), readable and changeable only by its owner.
The app loads them once per session (`src/lib/nicknames.ts`) and applies them where people are
loaded (`getAccess`, `checklistsFor`, `reviewsOfMyDay`, `loadJourney`, `listGroups`,
`loadBoard`), so screens that show `name || email` pick them up.

Better still, everyone can set their own name in **Profile → About you → Name**, which shows
for everyone they're connected with.
