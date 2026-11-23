import { encounters } from '../src/simulation';
import { DEFAULTS } from '../src/tuning';
import type { Encounter } from '../src/simulation';

// Retained seed keeps later encounter scenarios deterministic.
export const SHOOTER_SEED = 116;

export function firstShooter(seed = SHOOTER_SEED, settings = DEFAULTS.enemies): Encounter {
  for (let chunk = 0; chunk < 80; chunk++) {
    const shooter = encounters(seed, chunk, settings).find(hazard => hazard.kind === 'shooter');
    if (shooter) return shooter;
  }
  throw new Error(`No shooter found for scenario seed ${seed}`);
}
