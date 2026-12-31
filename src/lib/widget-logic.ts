/** What the home-screen widget's "Today" view shows, worked out from the day's data. */
import type { TrainingSession } from './api';
import { addDays } from './dates';
import type { PlanSession } from './training-plan-logic';
import { sessionLabel } from './targets';

/**
 * The day's training, one line each: sessions logged ("Padel · 18:00 · done") then the plan's
 * sessions still to do ("Lower-body strength · 45′"). At most three.
 */
export function trainingLines(sessions: TrainingSession[], planSessions: PlanSession[], date: string): string[] {
  const done = sessions
    .filter((s) => s.date === date && !s.missed)
    .map((s) => [sessionLabel(s), s.start_time ? s.start_time.slice(0, 5) : null, 'done'].filter(Boolean).join(' · '));
  const todo = planSessions
    .filter((p) => p.date === date && p.status === 'planned')
    .map((p) => `${p.title} · ${p.duration_min}′`);
  return [...done, ...todo].slice(0, 3);
}

/** "Week 3 of 12 · Day 17" for a plan on a date, or null outside it. */
export function planDayLabel(start: string, weeks: number, date: string): string | null {
  const day = Math.round((Date.parse(date) - Date.parse(start)) / 86_400_000) + 1;
  if (!Number.isFinite(day) || day < 1 || day > weeks * 7) return null;
  return `Week ${Math.ceil(day / 7)} of ${weeks} · Day ${day}`;
}

export const planEnd = (start: string, weeks: number) => addDays(start, weeks * 7 - 1);

export { applyWidgetTicks, checklistForWidget, widgetTicks } from './widget-checks';
