import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const directory = process.argv[2];
if (!directory) throw new Error('Supply the private experiment directory');
const result = JSON.parse(await readFile(join(directory, 'result.json'), 'utf8'));
if (result.phase !== 'complete') throw new Error('The bounded experiment has not completed');
const calls = (await readFile(join(directory, 'calls.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
if (calls.flatMap(call => call.result.metrics?.rpc ?? []).some(rpc => !Number.isSafeInteger(rpc.wireBodyBytes))) {
  throw new Error('Cannot summarize unknown RPC wire body lengths as measured bytes');
}
const samples = calls.filter(call => /^c[12]-[01]-\d+$/.test(call.label));
const stats = values => {
  const sorted = values.slice().sort((a, b) => a - b);
  return { count: values.length, min: sorted[0],
    median: (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2,
    p95: sorted[Math.ceil(sorted.length * .95) - 1], max: sorted.at(-1), total: values.reduce((a, b) => a + b, 0) };
};
const groups = {};
for (const codec of ['identity', 'gzip']) for (const region of ['us-east-1', 'us-west-1']) {
  const selected = samples.filter(call => call.label.split('-')[1] === (codec === 'identity' ? '0' : '1') && call.region === region);
  if (!selected.length) throw new Error(`Missing ${codec}/${region} sample`);
  groups[`${codec}/${region}`] = Object.fromEntries([
    ['roundTripMs', call => call.ms], ['handlerWallMs', call => Number(call.workerMs) - Number(call.packagingMs)],
    ['claimMs', call => call.result.metrics.rpc[0].ms], ['commitMs', call => call.result.metrics.rpc[1].ms],
    ['computeWallMs', call => call.result.metrics.computeMs], ['compressionWallMs', call => call.result.metrics.compressionMs],
    ['decompressionWallMs', call => call.result.metrics.decompressionMs], ['claimWireBytes', call => call.result.metrics.rpc[0].wireBodyBytes],
    ['commitRequestBytes', call => call.result.metrics.rpc[1].requestBytes],
  ].map(([name, select]) => [name, stats(selected.map(select))]));
}
const plateau = Object.fromEntries(['identity', 'gzip'].map((codec, arm) => {
  const selected = samples.filter(call => call.label.split('-')[1] === String(arm) && Number(call.label.split('-')[2]) >= 18);
  return [codec, {
    checkpointReadBytes: stats(selected.map(call => call.result.metrics.rpc[0].wireBodyBytes)),
    decodedBytes: stats(selected.map(call => call.result.metrics.decodedBytes)),
  }];
}));
const memory = calls.map(call => JSON.parse(call.memory ?? '{}'));
const rss = memory.map(value => value.rss ?? 0).filter(value => value > 0);
const report = {
  startedAt: result.startedAt, finishedAt: result.finishedAt,
  elapsedSeconds: (Date.parse(result.finishedAt) - Date.parse(result.startedAt)) / 1000,
  calls: result.calls, acceptedCheckpointWrites: result.writes, estimatedAllDirectionTransferBytes: result.estimatedTransfer,
  measuredRpcResponseBodyBytes: calls.flatMap(call => call.result.metrics?.rpc ?? []).reduce((sum, rpc) => sum + rpc.wireBodyBytes, 0),
  noAutomaticResponseCompression: calls.flatMap(call => call.result.metrics?.rpc ?? []).every(rpc => !rpc.contentEncoding),
  largestDecodedCheckpoint: Math.max(...samples.map(call => call.result.metrics.decodedBytes)),
  sampledMemory: { heap: Math.max(...memory.map(value => value.heapUsed ?? 0)), rss: rss.length ? Math.max(...rss) : null },
  statuses: Object.fromEntries([...new Set(calls.map(call => call.status))].map(status => [status, calls.filter(call => call.status === status).length])),
  groups, plateau,
  storage: result.snapshots.map(snapshot => ({ label: snapshot.label, at: snapshot.at, relationBytes: snapshot.relationBytes,
    databaseBytes: snapshot.databaseBytes, walBytes: snapshot.walBytes, walLsn: snapshot.walLsn,
    acceptedChunks: snapshot.acceptedChunks, evidenceBytes: snapshot.evidenceBytes, leaders: snapshot.leaders, tables: snapshot.tables })),
  checks: result.checks,
};
await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ elapsedSeconds: report.elapsedSeconds, calls: report.calls, writes: report.acceptedCheckpointWrites,
  transfer: report.estimatedAllDirectionTransferBytes, largestCheckpoint: report.largestDecodedCheckpoint,
  groups, plateau, storage: report.storage.map(({ label, relationBytes, databaseBytes }) => ({ label, relationBytes, databaseBytes })) }));
