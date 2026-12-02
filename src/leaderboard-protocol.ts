import { boolean, choice, fail, integer, list, nullable, object, optional, text } from './replay-format';

export const capabilityPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const capacityCodes = new Set(['SERVICE_BUDGET_EXHAUSTED', 'RATE_LIMITED', 'ADMISSION_BUSY', 'VERIFICATION_BUSY', 'VERIFIER_CAPACITY']);
export const isLeaderboardCapacity = (code: string): boolean => capacityCodes.has(code);
export const localCapacityMessage = 'Our leaderboard server limit has been reached. Your score for this run will remain local.';
export const capacityMessage = (code: string): string => code === 'SERVICE_BUDGET_EXHAUSTED' ?
  'Monthly score budget reached. Online scores resume next month.' :
  code === 'VERIFIER_CAPACITY' ? 'Score-service capacity reached. Try again later.' :
  'Score server busy. Try again shortly.';
const timestamp = (value: unknown) => { const s = text(value); return Number.isFinite(Date.parse(s)) ? s : fail(); };
const revision = (value: unknown) => { const s = text(value); return /^\d+$/.test(s) ? s : fail(); };
export function normalizeNickname(raw: string): string {
  if (!/^[A-Za-z0-9 .-]*$/.test(raw)) throw new Error('Use letters, numbers, spaces, dots or dashes.');
  const name = raw.replace(/^ +| +$/g, '');
  if (name.length < 1 || name.length > 16) throw new Error('Use 1-16 characters.');
  return name;
}
const nickname = (value: unknown) => {
  const s = text(value);
  return normalizeNickname(s) === s ? s : fail();
};
export const boardData = object({ boardId: text, ruleset: text, boardRevision: revision, updatedAt: timestamp,
  rows: list(object({ nickname, aiCredits: integer() }), 10) });
export type Board = ReturnType<typeof boardData>;
const head = object({ status: choice('prepared', 'active', 'replay_complete', 'verified', 'publication_decided', 'invalid', 'expired', 'revoked'),
  ruleset: text, nextSequence: integer(), tick: integer(), lastChunkHash: nullable(text), checkpointRevision: integer() });
const capability = object({ revision: integer(), expiresAt: timestamp, renewAfter: nullable(timestamp) });
const common = { head, capability };
export const runData = object(common);
export const preparedData = object({ ...common, runId: text, token: text, seed: integer(0, 0xffffffff), ruleset: text,
  limits: object({ revision, chunkTicks: integer(1), chunkCommands: integer(1), chunkBytes: integer(1),
    checkpointBytes: integer(1), queuedChunks: integer(1), preparedSeconds: integer(1),
    activeSeconds: integer(1), publicationSeconds: integer(1) }) });
export const chunkData = object({ ...common, receipt: object({ sequence: integer(), hash: text, startTick: integer(),
  endTick: integer(), gameOver: boolean, committedAt: timestamp }) });
export const finishedData = object({ ...common, result: object({ aiCredits: integer(), completedAt: timestamp, qualifies: boolean,
  boardRevision: revision, checkedAt: timestamp, publishUntil: timestamp }) });
export const publishedData = object({ ...common, publication: object({ outcome: choice('published', 'no_longer_qualifies'),
  nickname, decidedAt: timestamp, boardRevision: revision }) });
export const responseData = object({ ok: boolean, data: optional(value => value),
  error: optional(object({ code: text, message: optional(text), retryable: optional(boolean),
    retryAfterMs: optional(integer()), details: optional(value => value) })),
  meta: object({ requestId: text, serverTime: timestamp }) });
