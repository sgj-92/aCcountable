/**
 * What the widget shows. "macros": today's eaten amounts against the day's targets. "today":
 * calories left, the day's training, water and the day of your training plan.
 */
export interface MacroWidgetProps {
  mode?: 'macros' | 'today';
  /** The day these numbers are for (YYYY-MM-DD). On a later day the widget shows a fresh day. */
  date: string;
  kcal: number;
  kcalTarget: number;
  protein: number;
  proteinTarget: number;
  fat: number;
  fatTarget: number;
  carbs: number;
  carbsTarget: number;
  /** The day's training, one per line ("Padel · 18:00 · done"); empty for a rest day. */
  training?: string;
  waterMl?: number;
  waterTarget?: number;
  /** The training plan you're on (empty for none), so the day can be counted after midnight too. */
  planName?: string;
  planStart?: string;
  planWeeks?: number;
}

export const EMPTY_MACROS: MacroWidgetProps = {
  date: '',
  kcal: 0,
  kcalTarget: 0,
  protein: 0,
  proteinTarget: 0,
  fat: 0,
  fatTarget: 0,
  carbs: 0,
  carbsTarget: 0,
};

export interface MacroWidgetHandle {
  /** Show these numbers now, and a fresh day from midnight (iOS; Android refreshes when the app next updates it). */
  show(props: MacroWidgetProps): void;
}
