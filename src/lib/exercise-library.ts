/** Common exercises to pick from, grouped, with what to record for each. */
import type { ExerciseKind } from './workout-logic';

export type ExerciseGroup = 'Legs' | 'Push' | 'Pull' | 'Core' | 'Full body' | 'Cardio' | 'Mobility';
export interface LibraryExercise {
  name: string;
  group: ExerciseGroup;
  kind: ExerciseKind;
}

const w = (group: ExerciseGroup, names: string[], kind: ExerciseKind = 'weight'): LibraryExercise[] =>
  names.map((name) => ({ name, group, kind }));

export const EXERCISE_GROUPS: ExerciseGroup[] = ['Legs', 'Push', 'Pull', 'Core', 'Full body', 'Cardio', 'Mobility'];

export const EXERCISE_LIBRARY: LibraryExercise[] = [
  ...w('Legs', [
    'Back squat',
    'Front squat',
    'Goblet squat',
    'Bulgarian split squat',
    'Romanian deadlift',
    'Deadlift',
    'Trap bar deadlift',
    'Leg press',
    'Walking lunges',
    'Reverse lunges',
    'Step-ups',
    'Hip thrust',
    'Leg extension',
    'Leg curl',
    'Calf raises',
    'Kettlebell swing',
  ]),
  ...w('Legs', ['Box jumps', 'Air squats', 'Glute bridge', 'Jump squats', 'Lateral bounds'], 'reps'),
  ...w('Legs', ['Wall sit'], 'time'),
  ...w('Push', [
    'Bench press',
    'Incline dumbbell press',
    'Dumbbell bench press',
    'Overhead press',
    'Seated dumbbell shoulder press',
    'Landmine press',
    'Lateral raises',
    'Cable fly',
    'Triceps pushdown',
    'Overhead triceps extension',
  ]),
  ...w('Push', ['Push-ups', 'Dips', 'Pike push-ups'], 'reps'),
  ...w('Pull', [
    'Barbell row',
    'Dumbbell row',
    'Lat pulldown',
    'Seated cable row',
    'Chest-supported row',
    'Face pulls',
    'Rear delt fly',
    'Biceps curl',
    'Hammer curl',
    'Shrugs',
  ]),
  ...w('Pull', ['Pull-ups', 'Chin-ups', 'Inverted rows'], 'reps'),
  ...w('Core', ['Cable woodchop', 'Pallof press', 'Ab wheel rollout', 'Weighted Russian twist'], 'weight'),
  ...w('Core', ['Hanging leg raises', 'Dead bugs', 'Bird dogs', 'Bicycle crunches', 'Sit-ups', 'V-ups'], 'reps'),
  ...w('Core', ['Plank', 'Side plank', 'Hollow hold', 'Dead hang'], 'time'),
  ...w('Full body', ['Clean and press', 'Thrusters', 'Turkish get-up', 'Farmer’s carry', 'Sled push', 'Medicine ball slams', 'Wall balls']),
  ...w('Full body', ['Burpees', 'Mountain climbers', 'Jumping jacks', 'Skater jumps'], 'reps'),
  ...w('Cardio', ['Run', 'Treadmill run', 'Row (erg)', 'Bike', 'SkiErg', 'Swim', 'Walk'], 'distance'),
  ...w('Cardio', ['Assault bike intervals', 'Skipping', 'Shuttle runs', 'Stair climber'], 'time'),
  ...w('Mobility', ['Hip flexor stretch', 'World’s greatest stretch', 'Cat-cow', 'Thoracic rotations', 'Foam rolling', '90/90 hip switches'], 'time'),
];

/** The library's kind for each exercise, by name key. */
export const LIBRARY_KINDS = new Map(EXERCISE_LIBRARY.map((e) => [e.name.toLowerCase(), e.kind]));
