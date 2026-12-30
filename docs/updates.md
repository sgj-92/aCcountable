# App updates

Over-the-air updates (published by CI with `eas update`) reach people without a store release.

- **When it looks:** when the app opens, and each time you come back to it, at most every 15 minutes. Expo asks apps not to poll more often than that. A new update is downloaded in the background.
- **Coming back after 2+ minutes away** with an update downloaded: the app restarts straight into it, showing its background colour and a spinner. Nothing is mid-way at that point.
- **While you're using the app:** a banner at the top says "Update ready" with **Restart**. ✕ hides it until the next update. The update applies anyway the next time the app restarts.
- **Profile → App → Check for updates** still checks immediately.
- None of this happens in Expo Go, development builds or the website. The website loads the latest version whenever the page loads.
- Code: `src/components/update-banner.tsx`; timings in `src/lib/update-policy.ts`.
- Updates that need a new native build (app.json or config plugin changes) still go through the store or TestFlight.
