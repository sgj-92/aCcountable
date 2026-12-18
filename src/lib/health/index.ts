// Web (and anywhere without a health store): nothing to link.
import type { HealthBridge } from './types';

export const health: HealthBridge = {
  name: null,
  available: async () => false,
  connect: async () => false,
  workouts: async () => [],
  weights: async () => [],
  steps: async () => [],
  writeDay: async () => {},
  canWriteWeight: false,
  writeWeight: async () => null,
  deleteWeight: async () => {},
};
export type * from './types';
