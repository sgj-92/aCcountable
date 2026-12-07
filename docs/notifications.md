# Message notifications

When someone you're connected with (coach, friend, support group) messages you, your phone gets a
notification; tapping it opens the conversation. The web app doesn't get notifications.

How it works: each phone registers its Expo push token (`push_tokens`, via `claim_push_token`);
after sending a message the app asks the `coach` edge function to `notify`, which sends to the
other person's phones through Expo's push service and forgets phones that are gone.

The app asks for permission once you're connected to someone (or create / accept an invite).

## One-time setup

**iOS** — the next build needs the Push Notifications capability. Build on the Mac:

    npx eas-cli@latest build --platform ios --profile production --auto-submit

When asked to set up Push Notifications / generate an Apple Push key, answer yes.

**Android** — Expo sends Android notifications through Firebase Cloud Messaging:

1. In the Firebase console, create a project (or use one) and add an Android app with package
   `com.sgj92.accountable`. Download `google-services.json` and put it at the project root
   (it's safe to commit), or upload it as an EAS file variable named `GOOGLE_SERVICES_JSON`.
2. Firebase → Project settings → Service accounts → Generate new private key. Upload that JSON at
   expo.dev → the project → Credentials → Android → `com.sgj92.accountable` → FCM V1 service
   account key. Don't commit this one.
3. Rebuild the Android app.
