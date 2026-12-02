import { RankedReplay, inspectReplayChunk } from '../src/replay';
import { RANKED_RULES } from '../src/ranked-rules';
import { boolean, choice, integer, list, nullable, object, parseBounded, text } from '../src/replay-format';

export const MAX_EXPORT_BYTES = 64 * 1024 * 1024;
const hash = (value: unknown): string => {
  const result = text(value);
  if (!/^[a-f0-9]{64}$/.test(result)) throw new Error('Invalid evidence hash');
  return result;
};
const body = (value: unknown): string => {
  if (typeof value !== 'string' || new TextEncoder().encode(value).length > RANKED_RULES.chunkBytes)
    throw new Error('Invalid input chunk size');
  return value;
};
const receipt = object({ hash, sequence: integer(), startTick: integer(), endTick: integer(),
  gameOver: boolean, committedAt: text });
const envelope = object({
  schema: choice('fh-admin-replay-1'), protocol: choice(1), runId: text, ruleset: text,
  verifierSha256: hash, seed: integer(0, 0xffffffff), nickname: nullable(text),
  result: object({ aiCredits: integer(), tick: integer(1), nextSequence: integer(1, 100000),
    lastChunkHash: hash, checkpointSha256: hash, checkpointBytes: integer(1, RANKED_RULES.checkpointBytes),
    completedAt: text }),
  chunks: list(object({ sequence: integer(), previousHash: nullable(hash), fingerprint: hash, body, receipt }), 100000),
});
export type ReplayExport = ReturnType<typeof envelope>;
export async function sha256(source: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function parseReplayExport(source: string): Promise<ReplayExport> {
  let raw: unknown;
  try { raw = parseBounded(source, MAX_EXPORT_BYTES); }
  catch { throw new Error('Cannot read replay JSON. Choose an intact export no larger than 64 MiB.'); }
  if (!raw || typeof raw !== 'object' || !('schema' in raw) || raw.schema !== 'fh-admin-replay-1')
    throw new Error('Unsupported replay export schema. Use the current operator export command.');
  if (!('ruleset' in raw) || raw.ruleset !== RANKED_RULES.id)
    throw new Error(`Unsupported ruleset. This viewer supports only ${RANKED_RULES.id}. Keep the export for its matching viewer.`);
  const data = envelope(raw);
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data.runId))
    throw new Error('Invalid run identity');
  if (data.chunks.length !== data.result.nextSequence) throw new Error('Missing accepted input chunks');
  let tick = 0, previous: string | null = null;
  for (const [sequence, entry] of data.chunks.entries()) {
    const { batch, endTick } = inspectReplayChunk(entry.body), accepted = entry.receipt;
    if (entry.sequence !== sequence || batch.sequence !== sequence || batch.startTick !== tick ||
      entry.previousHash !== previous || accepted.sequence !== sequence || accepted.startTick !== tick ||
      accepted.endTick !== endTick || accepted.hash !== entry.fingerprint ||
      accepted.gameOver !== (sequence === data.chunks.length - 1))
      throw new Error('Incomplete or inconsistent accepted input/receipt sequence');
    const fingerprint = await sha256(`FH/chunk/v1\n${data.runId}\n${previous ?? 'none'}\n${entry.body}`);
    if (entry.fingerprint !== fingerprint) throw new Error('Input evidence hash mismatch');
    previous = fingerprint; tick = endTick;
  }
  if (tick !== data.result.tick || previous !== data.result.lastChunkHash)
    throw new Error('Terminal head does not match the accepted inputs');
  return data;
}

// Adapt recorded commands to the pinned verifier's existing public API. The verifier
// still owns input decoding and every simulation step; only synthetic chunk boundaries
// are removed so the original checkpoint sequence stays exact.
export class ReplayPlayback {
  readonly replay: RankedReplay;
  private chunk = 0;
  private command = 0;
  private offset = 0;
  private batches: ReturnType<typeof inspectReplayChunk>['batch'][];
  constructor(readonly data: ReplayExport) {
    this.replay = new RankedReplay(data.seed);
    this.batches = data.chunks.map(entry => inspectReplayChunk(entry.body).batch);
  }
  get done(): boolean { return this.chunk === this.batches.length; }
  step(): boolean {
    let advanced = false;
    while (!this.done) {
      const batch = this.batches[this.chunk]!, cmd = batch.commands[this.command]!;
      if (cmd.op === 'step' && advanced) return true;
      const next = cmd.op === 'step' ? { ...cmd, tick: this.replay.tick, count: 1 } : cmd;
      const sequence = this.replay.sequence;
      this.replay.apply(JSON.stringify({ protocol: batch.protocol, ruleset: batch.ruleset,
        sequence, startTick: this.replay.tick, commands: [next] }));
      this.replay.sequence = sequence;
      if (cmd.op === 'step') { advanced = true; this.offset++; }
      if (cmd.op !== 'step' || this.offset === cmd.count) { this.command++; this.offset = 0; }
      if (this.command === batch.commands.length) {
        this.command = 0; this.chunk++; this.replay.sequence++;
      }
    }
    return advanced;
  }
  async verify(): Promise<void> {
    if (!this.done) throw new Error('Replay has not reached its terminal tick');
    const canonical = this.replay.encodeCheckpoint(), result = this.data.result;
    if (!this.replay.simulation.gameOver || this.replay.simulation.coinCount !== result.aiCredits ||
      this.replay.tick !== result.tick || this.replay.sequence !== result.nextSequence ||
      new TextEncoder().encode(canonical).length !== result.checkpointBytes ||
      await sha256(canonical) !== result.checkpointSha256)
      throw new Error('Reproduction mismatch: terminal state or AI Credits differ from the exported server result.');
  }
}
