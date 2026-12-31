/** One checklist item on the widget: its tick id (see checklistRef), title and whether it's done. */
export interface WidgetCheck {
  k: string;
  t: string;
  d: boolean;
}

/**
 * What a widget shows. There are three widgets, one per view, sharing one layout: "macros"
 * (the Macros widget): today's eaten amounts against the day's targets. "today" (Today):
 * calories left, the day's training, water and the day of your training plan. "checklist"
 * (Checklist): today's checklist items from coaches, ticked off on the widget (iPhone) or
 * shown (Android).
 */
export interface MacroWidgetProps {
  mode?: 'macros' | 'today' | 'checklist';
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
  /** Today's checklist items (daily and some-days first, then weekly). */
  checklist?: WidgetCheck[];
  /** Ticks made on the widget since the app last read them: "<k>|1" (done) or "<k>|0" (undone). */
  queued?: string[];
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
  /**
   * Show these numbers now, and a fresh day from midnight (iOS; Android refreshes when the app next
   * updates it). Ticks made on the widget since the last update are kept on it and passed to
   * `onTicks` to be saved.
   */
  show(props: MacroWidgetProps): void;
  /** Receives ticks made on the widget (iPhone), oldest first. */
  onTicks?: (ops: string[]) => void;
}

/** The widgets, by name (as in app.json), and the view each shows. */
export const WIDGETS = [
  { name: 'Macros', mode: 'macros' },
  { name: 'Today', mode: 'today' },
  { name: 'Checklist', mode: 'checklist' },
] as const;
