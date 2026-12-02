import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const directory = process.argv[2];
if (!directory) throw new Error('Supply the private build directory');
const credentials = JSON.parse(await readFile(join(directory, 'credentials.json'), 'utf8'));
const fixtures = JSON.parse(await readFile(join(directory, 'fixtures.json'), 'utf8'));
const module = await readFile(join(directory, 'service.mjs'), 'utf8');
const artifact = await readFile(join(directory, 'verifier.mjs'), 'utf8');
const endpoint = 'https://detgnlgsdehntggaakxn.supabase.co/functions/v1/private-transaction-probe';
const startedAt = Date.now(), limit = { milliseconds: 1800000, calls: 450, writes: 360, relation: 50000000, transfer: 200000000 };
const state = { startedAt: new Date(startedAt).toISOString(), calls: 0, writes: 0, estimatedTransfer: 0, phase: 'starting', snapshots: [] };
const secrets = [{ label: 'operator', token: credentials.token }];
const checks = [];
let baseline;
let saving = Promise.resolve();
const save = () => {
  const contents = JSON.stringify({ ...state, checks }, null, 2);
  saving = saving.then(() => writeFile(join(directory, 'result.json'), contents));
  return saving;
};
const checkpoint = async phase => { state.phase = phase; await save(); console.log(JSON.stringify({ phase, calls: state.calls, writes: state.writes })); };
const until = async time => {
  if (time - startedAt >= limit.milliseconds || time >= credentials.expiresAt) throw new Error('Experiment deadline would be exceeded');
  await sleep(Math.max(0, time - Date.now()));
};
async function call(label, route, payload, options = {}) {
  if (Date.now() - startedAt >= limit.milliseconds || state.calls >= limit.calls || state.writes >= limit.writes ||
    state.estimatedTransfer + 2000000 >= limit.transfer) throw new Error('Experiment budget reached');
  const body = JSON.stringify({ module, payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
    ...(route === '/fixture' ? { artifact } : {}) });
  const region = options.region ?? 'us-east-1';
  const headers = { 'content-type': 'application/json', 'x-run-capability': options.token ?? credentials.token,
    'x-private-experiment': credentials.token, 'x-region': region, ...options.headers };
  const start = performance.now();
  state.calls++;
  const response = await fetch(`${endpoint}${route}?forceFunctionRegion=${region}`, {
    method: 'POST', headers, body, signal: AbortSignal.timeout(20000),
  });
  const text = await response.text(), result = JSON.parse(text);
  const requestBytes = Buffer.byteLength(body), responseBytes = Buffer.byteLength(text);
  state.estimatedTransfer += requestBytes + responseBytes +
    (result.metrics?.rpc ?? []).reduce((sum, rpc) => sum + rpc.requestBytes + rpc.jsonBytes, 0) + 4096;
  if (response.ok && result.metrics?.replayed) state.writes++;
  const data = result.data ? { ...result.data } : undefined;
  if (data) delete data.token;
  await appendFile(join(directory, 'calls.jsonl'), JSON.stringify({ label, at: new Date().toISOString(),
    route, status: response.status, requestedRegion: region, region: response.headers.get('x-sb-edge-region'),
    ms: performance.now() - start, packagingMs: response.headers.get('x-fh-packaging-ms'),
    workerMs: response.headers.get('x-fh-worker-ms'), memory: response.headers.get('x-fh-memory'),
    requestBytes, responseBytes, result: { ...result, ...(data ? { data } : {}) } }) + '\n');
  await save();
  assert.equal(response.status, options.status ?? (route === '/fixture' ? 201 : 200), `${label}: ${result.error?.code ?? result.error}`);
  return result;
}
async function fixture(label, codec = 'gzip-base64', profile = 'normal') {
  const response = await call(label, '/fixture', { codec, profile });
  const run = { ...response.data, created: Date.now(), previous: 'none', receipts: [] };
  secrets.push({ label, id: run.runId, token: run.token });
  await writeFile(join(directory, 'run-credentials.json'), JSON.stringify(secrets), { mode: 0o600 });
  return run;
}
async function chunk(run, fixture, index, label, region) {
  const response = await call(label, `/runs/${run.runId}/chunks`, fixture.chunks[index], {
    token: run.token, region, headers: { 'x-previous-chunk-hash': run.previous },
  });
  assert.equal(response.metrics.checkpointHash, fixture.expected[index].hash, `${label} checkpoint parity`);
  assert.equal(response.data.head.tick, fixture.expected[index].tick);
  assert.equal(response.data.receipt.gameOver, fixture.expected[index].gameOver);
  assert.deepEqual(response.metrics.rpc.map(rpc => rpc.op), ['claim', 'commit']);
  run.previous = response.data.receipt.hash; run.head = response.data.head;
  run.receipts.push(response.data.receipt); run.lastCommit = Date.now();
}
async function snapshot(label) {
  const response = await call(label, '/metrics', {});
  const metrics = response.data;
  baseline ??= metrics.relationBytes;
  assert.equal(metrics.publicAdmission, false);
  assert.ok(metrics.relationBytes - baseline < limit.relation, 'Relation allocation budget');
  state.snapshots.push({ label, ...metrics }); await save();
  return metrics;
}
async function cycle(number, runs) {
  await checkpoint(`cycle-${number}`);
  for (let index = 0; index < 24; index++) {
    await until(Math.max(...runs.map(run => run.created)) + (index + 1) * 10000 + 250);
    const region = (index + number) % 2 === 0 ? 'us-east-1' : 'us-west-1';
    await Promise.all(runs.map((run, arm) => chunk(run, fixtures.journey, index, `c${number}-${arm}-${index}`, region)));
    if (number === 1 && index === 0) {
      const retry = await call('identical-receipt', `/runs/${runs[0].runId}/chunks`, fixtures.journey.chunks[0],
        { token: runs[0].token, headers: { 'x-previous-chunk-hash': 'none' } });
      assert.equal(retry.metrics.replayed, false); assert.deepEqual(retry.data.receipt, runs[0].receipts[0]);
      assert.equal(retry.metrics.rpc.length, 1);
      const changed = JSON.parse(fixtures.journey.chunks[0]);
      changed.commands.push({ op: 'effects', tick: 600, reduced: false });
      await call('conflicting-receipt', `/runs/${runs[0].runId}/chunks`, changed,
        { token: runs[0].token, headers: { 'x-previous-chunk-hash': 'none' }, status: 409 });
      await call('wrong-run-credential', `/runs/${runs[1].runId}/chunks`, fixtures.journey.chunks[0],
        { token: runs[0].token, headers: { 'x-previous-chunk-hash': 'none' }, status: 401 });
      checks.push('Immutable receipt skips replay; conflicting fingerprint and cross-run credential are rejected');
    }
  }
  return snapshot(`cycle-${number}-peak`);
}

try {
  await snapshot('baseline');
  const first = [await fixture('cycle-1-identity', 'identity'), await fixture('cycle-1-gzip')];
  await cycle(1, first);
  await checkpoint('terminal-races');
  const terminals = [await fixture('terminal-a'), await fixture('terminal-b')];
  for (let index = 0; index < fixtures.terminal.chunks.length; index++) {
    await until(Math.max(...terminals.map(run => run.created)) + (index + 1) * 10000 + 250);
    await Promise.all(terminals.map((run, i) => chunk(run, fixtures.terminal, index, `terminal-${i}-${index}`, 'us-east-1')));
  }
  for (const [i, run] of [...terminals].reverse().entries()) {
    const head = { nextSequence: run.head.nextSequence, tick: run.head.tick, lastChunkHash: run.head.lastChunkHash };
    const finish = await call(`finish-${i}`, `/runs/${run.runId}/finish`, head, { token: run.token });
    assert.equal(finish.data.result.aiCredits, 87); assert.equal(finish.data.result.qualifies, true);
    run.finish = finish.data.result;
  }
  const published = await Promise.all(terminals.map((run, i) =>
    call(`publish-${i}`, `/runs/${run.runId}/publish`, { nickname: `Fixture ${i}` }, { token: run.token })));
  assert.ok(published.every(value => value.data.publication.outcome === 'published'));
  const again = await call('publication-retry', `/runs/${terminals[0].runId}/publish`, { nickname: 'Fixture 0' },
    { token: terminals[0].token });
  assert.deepEqual(again.data.publication, published[0].data.publication);
  await call('publication-rename-rejected', `/runs/${terminals[0].runId}/publish`, { nickname: 'Changed' },
    { token: terminals[0].token, status: 409 });
  checks.push('Two real terminal replays score 87; concurrent one-shot publication and immutable nickname receipt');

  await until(Math.max(...first.map(run => run.lastCommit)) + 101000);
  const second = [await fixture('cycle-2-identity', 'identity'), await fixture('cycle-2-gzip')];
  const short = await fixture('renewal-control', 'gzip-base64', 'short');
  await until(Date.parse(short.capability.renewAfter) + 100);
  const renewed = await call('renew', `/runs/${short.runId}/renew`, { expectedRevision: 0 }, { token: short.token });
  const renewedAgain = await call('renew-retry', `/runs/${short.runId}/renew`, { expectedRevision: 0 }, { token: short.token });
  assert.deepEqual(renewedAgain.data.capability, renewed.data.capability);
  await until(Date.parse(short.capability.expiresAt) + 100);
  await call('cleanup-after-renew', '/cleanup', {});
  const control = await snapshot('renewed-and-leader-preservation');
  assert.ok(control.runs.some(run => run.id === short.runId && run.status === 'active'));
  assert.equal(control.leaders, 2);
  assert.ok(second.every(run => control.runs.some(row => row.id === run.runId && row.status === 'active')));
  checks.push('Renew retry does not extend again; cleanup after original expiry preserves renewed/live/leader rows');
  await until(Date.parse(renewed.data.capability.expiresAt) + 100);
  await call('expired-renew-rejected', `/runs/${short.runId}/renew`, { expectedRevision: 1 }, { token: short.token, status: 410 });
  await sleep(11000);
  await call('cleanup-cycle-1', '/cleanup', {});
  const cleaned = await snapshot('after-cycle-1-cleanup');
  assert.ok(first.every(run => !cleaned.runs.some(row => row.id === run.runId)));
  await cycle(2, second);
  await until(Math.max(...second.map(run => run.lastCommit)) + 101000);
  await call('cleanup-cycle-2-expire', '/cleanup', {});
  await sleep(11000);
  await call('cleanup-cycle-2-purge', '/cleanup', {});
  await snapshot('after-cycle-2-cleanup');
  await checkpoint('autovacuum-observation');
  await sleep(70000);
  const final = await snapshot('final');
  assert.equal(final.runs.length, 2); assert.equal(final.leaders, 2); assert.equal(final.acceptedChunks, 6);
  assert.ok(final.runs.every(run => run.leader && run.score === 87 &&
    run.checkpointHash === fixtures.terminal.expected.at(-1).hash));
  assert.notEqual(final.runs[0].completionOrder, final.runs[1].completionOrder);
  checks.push('Both cycles reclaim expired nonleader evidence; both leaders retain complete verified state and all six chunks');
  const fingerprints = secrets.map(({ label, token }) => ({
    label, full: createHash('sha256').update(token).digest('hex'),
    prefix10: createHash('sha256').update(token.slice(0, 10)).digest('hex'),
  }));
  await writeFile(join(directory, 'credential-log-hashes.json'), JSON.stringify(fingerprints, null, 2));
  state.finishedAt = new Date().toISOString();
  await checkpoint('complete');
} catch (error) {
  state.failure = error instanceof Error ? error.message : 'Unknown failure';
  state.finishedAt = new Date().toISOString();
  await checkpoint('failed');
  process.exitCode = 1;
}
