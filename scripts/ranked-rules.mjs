import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const files = [
  'src/simulation.ts', 'src/simulation-state.ts', 'src/replay-format.ts', 'src/replay.ts', 'src/ranked-rules.ts',
  'src/camera.ts', 'src/deterministic-math.ts', 'src/visibility.ts', 'src/visibility-data.json', 'src/tuning.ts', 'src/defaults.json',
  'src/color.ts', 'src/coin-flight.ts', 'src/coin-appearance.ts', 'src/copilot-pickup.ts', 'src/turret.ts', 'src/intercept.ts', 'src/walker.ts',
];
const hash = createHash('sha256');
for (const path of files) hash.update(path + '\0').update(await readFile(path)).update('\0');
const output = JSON.stringify({ id: `fh-replay-1-${hash.digest('hex')}`, files }, null, 2) + '\n';
const path = 'src/ranked-rules.json';
if (process.argv.includes('--check')) {
  if (await readFile(path, 'utf8') !== output) throw new Error('Ranked rules changed: regenerate and review the ruleset before activation');
} else await writeFile(path, output);
