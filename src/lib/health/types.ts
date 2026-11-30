/** One workout from Apple Health or Health Connect. */
export interface HealthWorkout {
  /** The workout's id in Health (stable, used to handle each workout once). */
  id: string;
  start: Date;
  end: Date;
  /** The activity, as a readable name ("Paddle Sports", "High Intensity Interval Training"). */
  name: string;
  /** Calories burned, or null if Health has none. */
  kcal: number | null;
  /** True when `kcal` is total energy (resting included); false when it's active energy only. */
  kcalIsTotal: boolean;
}

export interface HealthWeight {
  at: Date;
  kg: number;
}

/** A day's food, written to Health as one entry per nutrient. */
export interface HealthDay {
  date: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface HealthBridge {
  /** "Apple Health" or "Health Connect"; null where there's none (web). */
  name: string | null;
  available(): Promise<boolean>;
  /** Asks for access (the system sheet). True if it can be used now. */
  connect(): Promise<boolean>;
  workouts(from: Date, to: Date): Promise<HealthWorkout[]>;
  weights(from: Date, to: Date): Promise<HealthWeight[]>;
  /** Replaces what aCcountable wrote for that day. */
  writeDay(day: HealthDay): Promise<void>;
}
