/** When to look for an app update, and when it's safe to restart into one without asking. */

/** Look again on coming back to the app, at most this often (Expo asks apps not to poll). */
export const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Away at least this long: restart into a downloaded update as the app opens, no banner. */
export const AWAY_RESTART_MS = 2 * 60 * 1000;

export const shouldCheck = (lastCheckAt: number | null, now: number) => lastCheckAt == null || now - lastCheckAt >= CHECK_EVERY_MS;

/** Coming back after a while with an update downloaded: nothing's mid-way, so just restart. */
export const shouldRestartOnReturn = (pending: boolean, awayMs: number | null) => pending && awayMs != null && awayMs >= AWAY_RESTART_MS;
