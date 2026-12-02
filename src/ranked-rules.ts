import { DEFAULTS } from './tuning';
import identity from './ranked-rules.json' with { type: 'json' };

export function freezeRules<T extends object>(value: T): T {
  for (const child of Object.values(value)) if (child && typeof child === 'object') freezeRules(child);
  return Object.freeze(value);
}

export const RANKED_RULES = freezeRules({
  id: identity.id,
  protocol: 1 as const,
  configuration: structuredClone(DEFAULTS),
  // Engineering bounds, not a run-duration limit or a proven hosted quota budget.
  chunkTicks: 600, chunkCommands: 1024, chunkBytes: 64 * 1024, queuedChunks: 4, checkpointBytes: 8 * 1024 * 1024,
});
