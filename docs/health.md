# Apple Health and Health Connect

aCcountable links with Apple Health on iPhone and Health Connect on Android
(Profile → Food and training data). Turned on per device.

- **Workouts in** (last 30 days at first, then since the last sync, on opening the app at
  most every 10 minutes):
  - kept as workout history, which drives your personal burn rates (like the WHOOP import);
  - a workout that matches a planned session (same day and activity) confirms it with the
    actual calories and length;
  - a workout from the last 3 days with nothing planned becomes a session ("From Apple
    Health"), unless the day already has a session of that activity.

  Each Health workout is handled once (its id is remembered on the device).
- **Weight in:** the latest reading for each day that has no weigh-in yet. Your own weigh-ins
  are never overwritten. The profile weight follows the trend.
- **Food out:** each day's calories, protein, carbs and fat, written a moment after they change
  and replacing what was written for that day before. Apple Health gets one entry per nutrient
  at midday; Health Connect gets one Nutrition record per day.

Calories: HealthKit workouts carry active energy, so the resting burn for the workout's length is
added to match WHOOP's totals. Health Connect's total calories are used when there are any,
otherwise its active calories.

Code: `src/lib/health/` (one bridge per platform), `src/lib/health-sync.ts` and
`src/lib/health-sync-logic.ts` (tested). Native libraries: `@kingstinct/react-native-healthkit`,
`react-native-health-connect` (minimum Android SDK 26, set with `expo-build-properties`).

Health access is native, so it needs new builds. Adding HealthKit changes the app's Apple
capabilities, which needs a new provisioning profile: run one iOS build from a Mac (see
docs/widgets.md for the command) and say yes to replacing the profile.
