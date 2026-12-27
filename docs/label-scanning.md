# Scanning a nutrition label

For foods that aren't in USDA or Open Food Facts.

- **Where:** Add food has "Not listed? Scan its nutrition label" under the scan buttons. When a scanned barcode isn't found, a card offers "Scan the nutrition label" for that barcode.
- **Photos:** up to 3 of the same pack: the nutrition table, plus the front if you want the name read. They're sent at up to 1800 px because labels have small print.
- **Reading:** the `analyze-food` function with `mode: 'label'`. It copies the figures printed on the pack and doesn't estimate:
  - it uses the per 100 g/ml column;
  - if the label only gives values per serving, it works out per 100 g and flags the result as `derived`;
  - kJ is converted to kcal (÷ 4.184);
  - it uses the as-sold column, not as-prepared.
  - Each read counts toward the daily AI photo limit, the same as meal photos.
- **Checking:** the form shows per-100 values, the serving and quick amounts (the serving, 100 g, the whole pack). It warns when the calories don't add up from protein, carbs and fat, which usually means a digit was misread.
- **Saving:**
  - The entry is logged as a manual entry.
  - "Save to Pantry" is on by default. The food is saved with its serving as a unit (e.g. "bar", 40 g) and filed under the barcode, so scanning that barcode again finds it before the databases are checked.
  - Opened from the Pantry, it only saves there.
- No native changes: it uses the camera and photo library permissions the app already has.

# Invites and existing logins

On an invite link, "I have a login" covers the usual problems:

- **Wrong password:** "Forgot password?" sends a reset email. The link opens `https://accountable-app.expo.app/reset-password` on the website, where you choose a new password, then sign in on the phone.
- **Email never confirmed:** "Resend confirmation email".
- **The invite carries on:** the code is remembered on the phone and the invite opens again once you're signed in.

**Supabase setting needed:** under Authentication → URL Configuration, add `https://accountable-app.expo.app/reset-password` to the Redirect URLs, plus the same path on your own domain if you use one. Without it, Supabase sends reset links to the Site URL. If that's the website, the reset page still picks the link up.
